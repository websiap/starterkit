# Keluarga Kita: specification

Status: draft, 2026-12-02. Product name "Keluarga Kita" (decided by the user; `appName` in `src/project/config.ts`).

## 1. What it is

A self-hosted household app for one family: money, bills, chores, meals, stock, schedules, the things the family
owns (taxes, servicing, warranties), and a little time for each other, in one place. A family installs its own copy into its own Cloudflare account (the starter's web
installer, or `bun run deploy`). Every member signs in with their own account and sees the same family data.

**One deployment = one family.** There is no multi-tenancy, no trial, no price, no payment, and no operator: the
family owns the Worker, the data, and the backups.

### Reference products (behaviour only)

Studied on 2026-12-02: seruma.app (money + family agenda + couple), ahluna.app (the same, plus Muslim worship
and children's Qur'an memorisation), rumiq.id (household operations: chores, meals, kitchen stock, inventory).
Read them for flows and scope only. **Copy no text, card prompts, recipes, images, names, or styles.** Every
piece of content (conversation cards, recipes, checklists, category names) is written for this project.

The closest starter project is `usecase/catatbareng` (one household's shared expense book). The meal data and the
assistant are adapted from `usecase/ai-agent-meal-helper` (sections 4.4 and 4.8). The asset module (4.9) takes the
idea of retiring an asset with its history kept from `docs/asset-management/SPEC.md` on `main` (an organisation's
asset register); the rest of that spec (custodians, QR labels, locations as master data) is not for a household.

### Goals

- Installable by a non-developer through the web installer (`src/project/installer.json`), on the Cloudflare
  free plan.
- **Realtime:** a change made on one device shows on every other open device within about 2 seconds, without a
  refresh (section 4.2).
- Mobile-first, installable PWA; works on a phone browser without a store.
- Each module can be turned on or off for the family (admin setting), and hidden per member.
- Data stays in the family's account; the starter's backup and restore cover everything.
- Optional AI: the family can let an assistant record and look things up by chat, inside the app with their own
  model provider, or from an AI app they already use (Claude, ChatGPT) through MCP (section 4.8).

### Non-goals (v1)

- Serving several families from one deployment.
- Native iOS/Android apps.
- Live prices of gold, stocks, or mutual funds (values are entered by hand).
- Google Sheets sync.
- An AI model shipped with the app: the family brings its own provider and key, or uses MCP.
- Multiple currencies. Everything is whole rupiah (`INTEGER`).
- Languages other than Indonesian.

## 2. People and roles

The starter's roles are used as they are; only their labels change (`roleLabels` in `src/project/config.ts`).

| Code | UI | What they may do |
|---|---|---|
| `admin` | Pengelola rumah | Everything, plus accounts, module switches, settings, backup. The first admin is created at `/setup` right after installing. Several admins are allowed (both parents). |
| `member` | Anggota | Reads and writes every enabled module. |

- Children do not get accounts. A parent records their data (child profiles, see 4.7).
- No limit on the number of accounts.

## 3. Accounts

- Starter defaults: username login, public signup closed (and it stays closed), optional Google login.
- Members join through **invitation links** (3.1). The starter's users page stays available to admins as a
  fallback (add an account with a temporary password, reset a password, deactivate).
- An admin deleting an account keeps that account's past entries, shown with the name they had (a snapshot name
  column next to `created_by`). The starter's `userDeleted` hook removes R2 objects only that account owned
  (none in v1: files belong to the family).

### 3.1 Invitation links

**Admin side** (Lainnya → Anggota, admins only)
- "Buat link undangan": optional note (who it is for, shown only in the admin's list) and role (Anggota by
  default, or Pengelola rumah). The link is `https://<app>/gabung/<token>`.
- The token is 32 random bytes (base64url). Only its SHA-256 hash is stored (`family_invites.token_hash`), like the
  starter's sessions, so the link is shown **once**, right after it is made, with "Bagikan ke WhatsApp"
  (`https://wa.me/?text=...`, the message holds the link and nothing else) and "Salin link". To send it again,
  make a new one.
- Each link: single use, expires after 7 days, revocable ("Batalkan"). The list shows active links (note, role,
  expiry), then used ones (who joined and when). At most 10 active links at a time.

**Joining** (`/gabung/<token>`, a public page)
- Valid link: the page shows the family name and asks for name, username, and password (with confirmation),
  under the starter's rules (username format, `passwordMinLength`). The account is created with the invite's role
  and **does not** have to change its password; the new member is signed in and lands on Beranda.
- Invalid, expired, revoked, or used link: one message for all, "Link undangan tidak berlaku. Minta link baru ke
  pengelola rumah." (no hint which case it is).
- Already signed in: "Kamu sudah masuk sebagai <name>. Keluar dulu untuk memakai undangan ini."
- Username taken: "Username sudah dipakai." The link stays usable.
- Attempts are limited per client with the starter's attempt keys (`reserveAttemptKeys`), as login is.

**Server** (`family/invites.ts`, run inside the Durable Object)
- `familyJoin` is a `write` method: hash the password first (the only `await`), then in one synchronous
  `transactionSync`: find the invite by token hash, check unused, unrevoked, unexpired; check the username is free;
  `insertAccount(sql, username, hash, role, false)` from `features/auth/server.ts`; mark the invite used
  (`used_by`, `used_at`); `addSession`; write the activity row "<name> bergabung lewat undangan". Two people
  opening the same link at once: exactly one account is created.
- `POST /api/family/join` exports `access = 'public'` (same Origin and JSON still required) and sets the session
  cookie like the starter's login route.
- Invite create, list, and revoke are admin-only routes under `/api/admin/family/invites`.
- Joining with Google is not in v1 (the starter does not link a Google identity to an existing account).

## 4. Modules

Each module is its own plugin. A setting per module (`family.modules.<name>`, admin only) turns it on or off; a
turned-off module keeps its data, its routes answer 404, and its sidebar entries and Beranda cards disappear.
Each member may also hide an enabled module from their own menu (a preference in their profile).

### 4.1 `family` (core, always on)

- **Beranda** (`/app`): "Hari ini" — budget left this month, bills due in 7 days, today's chores for me,
  today's menu, upcoming events and special dates, low-stock items, asset taxes and servicing due, prayer times if Ibadah is on. Each card comes
  from the module that owns the data (a read method per module, joined in the route).
- **Quick add** (floating button): one sheet with tabs Pengeluaran, Pemasukan, Tugas, Belanja.
- **Activity** ("Aktivitas"): the last 100 changes, "Rina mencatat Belanja Rp124.000".
- **Reminders and jobs:** the only `alarm` owner. Table `family_jobs (id, kind, run_at, payload, attempts)`.
  Modules insert jobs through a helper from `family/jobs.ts` in the same transaction as their write; the alarm
  runs due jobs by `kind` through a static map and re-arms for the next `run_at`.
- **Notifications:** Web Push. The VAPID key pair is generated on first use and kept in the database (no extra
  secret for the installer to ask). Subscriptions per device in `family_push_subscriptions`. Each member chooses
  which kinds they get (bills, chores, others' entries, events). On iPhone, push works only from the installed
  PWA (iOS 16.4+); the settings page says so. Without push, the in-app bell (unread list) still works.
- **Privacy:** "Sembunyikan nominal" per member (client-only, amounts shown as `Rp •••`).
- **Export:** transactions as CSV for every member; the full backup is the starter's.
- **Family settings** (admin): family name, timezone (default `Asia/Jakarta`), module switches.

### 4.2 Realtime (part of `family`)

Every module is built on this from its first screen; it is not added later. The pattern is the one
`usecase/catatbareng` uses (`src/features/catatbareng/realtime.ts` there).

**Server**
- `GET /api/family/live` (a session route) upgrades to a WebSocket and forwards to `Db.fetch`; the `family`
  plugin's `fetch` hook accepts it with `state.acceptWebSocket(socket, ['family'])` (hibernatable, so idle sockets
  cost nothing) and stores `{ sessionHash, userId }` as the socket's attachment. `init` sets a ping/pong
  auto-response so keep-alives never wake the object.
- `afterWrite` (runs inside the write lock after every write method) maps the method name to its module by prefix
  (`money…` → `money`, `house…` → `house`, …) and sends each open socket of this plugin
  `{"t":"changed","m":"<module>","by":<userId>}`. **Never record contents**: a personal wallet or the couple module
  must not leak through the socket. The client refetches through the normal routes, which apply the access rules.
- Before each send the socket's session is checked again (expired, revoked, deactivated, or must change password →
  close with 4001 "Sesi berakhir"). `webSocketMessage` answers `ready`; `webSocketClose`/`Error` only close.
  WebSocket hooks never write.
- A write method that fails sends nothing (`afterWrite` sees the error result and skips it).

**Browser**
- `client.ts` `session` hook opens one socket per tab after sign-in; `logout` closes it.
- On `changed`: invalidate the React Query keys of module `m` (every query key starts with its module name), plus
  `beranda` and `activity`. React Query refetches only what is on screen.
- When the change came from another account, show a small toast built from the newest activity row
  ("Dimas menambah Telur ke belanja"); the activity route, not the socket, supplies the text.
- Reconnect with backoff (1 s doubling to 30 s), immediately on `online` and when the tab becomes visible; after a
  reconnect invalidate everything, since events may have been missed. A small "Menyambung ulang…" indicator shows
  after 5 s disconnected; writes still go through HTTP and work without the socket.
- Concurrent edits: every record carries `version`; a stale edit gets 409 and the form offers "Muat ulang".
  Ticking a checklist item (chore, shopping, mutaba'ah) sends the wanted state (`done: true` or `false`), never
  "toggle", so two people ticking at once agree.

**Not in v1:** typing indicators, presence, offline writes queued for later (catatbareng has one; revisit after v1).

### 4.3 `money` (Uang)

- **Wallets** (Dompet): cash, bank, e-wallet, credit card; opening balance; balance = opening + entries.
  Shared wallets (default) and personal wallets (visible to their owner only, checked in `server.ts`).
- **Categories** (Kategori) with one level of sub-category, income or expense; archived, never deleted when used.
  Seeded with a short default list written for this project.
- **Entries** (Transaksi): income, expense, transfer between wallets (a transfer is neither income nor expense;
  cash withdrawal is a transfer). Date, amount, wallet, category, note, who recorded it. Optional receipt photo
  (R2); with the assistant on, a photo of a receipt can become the entry (4.8).
- **Budgets** (Anggaran): monthly amount per category; warning at 80% and 100%; month = calendar month in the
  family timezone.
- **Allocations** (Pos): optional split plan for income (e.g. 50% kebutuhan, 30% tabungan...) applied to an
  income entry with one tap, producing transfers.
- **Recurring bills** (Tagihan): name, amount (fixed or estimated), due day, wallet, category, reminder days
  before. "Bayar" records the expense and marks the period paid. Overdue list on Beranda.
- **Debts & receivables** (Utang & Piutang): counterparty, principal, schedule, payments; installment calculator
  (flat, annuity, flat margin/murabahah), tenor table shown before saving.
- **Savings goals** (Tabungan): target, due date, monthly need computed; deposits are transfers to a goal wallet.
- **Net worth** (Neraca) = wallets + current value of active assets (from `assets`, 4.9, when that module is on)
  − debts.
- **Reports** (Laporan): monthly cash flow for 6 months, spending by category, by member, budget vs actual.

### 4.4 `house` (Rumah)

- **Chores & routines** (Tugas): title, assignee (a member or "siapa saja"), repeat (none, daily, weekly days,
  monthly day), due time, done by whom and when. "Pembagian" view: done count per member this week.
- **Recipes** (Resep): title, servings, structured ingredients (numeric quantity or none, unit, name, note), steps,
  tags, optional source photo. Quantities scale with the servings asked for. Seeded with ~10 recipes written for
  this project; families add their own (with the assistant on, also from a photo of a recipe). The data shape
  follows `usecase/ai-agent-meal-helper`, shared by the family instead of per user.
- **Meal plan** (Menu): entries of date, meal (pagi, siang, malam, camilan), `recipe_id` or free text, servings.
- **Shopping lists** (Belanja): one or more named lists (default "Belanja"); items with quantity, unit, name, who
  added them, and `recipe_id` when bought for a recipe. "Masukkan bahan ke belanja" (from a recipe or from the
  week's menu) scales the ingredients, merges items of the same name and unit, and leaves out what kitchen stock
  already covers, listing what it left out. Checking items off and pressing "Selesai belanja" records one expense
  (amount entered, wallet chosen) through `money` when that module is on.
- **Kitchen stock** (Stok): item, qty, unit, minimum, expiry date; low stock and expiring-in-3-days on Beranda;
  "Tambah ke belanja".
- Household items, their warranties, and their maintenance are in `assets` (4.9).
- **Emergency** (Darurat): important numbers and notes (PLN, PDAM, hospital, family doctor), one tap to call.

### 4.5 `agenda` (Agenda)

- **Calendar** (Kalender): family events (title, date/time or all day, who, repeat, reminder), month and list views,
  conflict hint when two events of the same member overlap.
- **Special dates** (Hari spesial): birthdays and anniversaries, yearly reminder, age/years shown.
- Bills, chores, asset schedules and warranty ends, and meal entries appear on the calendar read-only (from their
  modules).

### 4.6 `couple` (Berdua)

- **Conversation cards** (Kartu obrolan): decks of prompts written for this project (e.g. "Kenangan", "Mimpi",
  "Keuangan", "Ringan"); draw one, mark as discussed, add a note. Only the two accounts chosen as the couple
  (admin setting) see the module; `server.ts` checks it.
- **Quality time**: log moments (date, what, optional photo); Beranda shows "x hari sejak terakhir berdua".
- **Journal** (Jurnal): family entries with date and photo, visible to everyone.

### 4.7 `worship` (Ibadah, after the first release)

Not in v1 (decided by the user on 2026-12-02). Described here so the other modules leave room for it (the
Beranda card, the module switch); when it ships it is off by default.


- **Prayer times** computed in the browser with the `adhan` library, Kemenag parameters (Fajr 20°, Isha 18°),
  city chosen from a bundled list of Indonesian cities with coordinates (no network call). Countdown on Beranda.
- **Hijri date** via `Intl.DateTimeFormat('id-u-ca-islamic-umalqura')`, with a note it may differ by 1–2 days
  from the Kemenag announcement; sunnah fasting days (Monday/Thursday, ayyamul bidh, Arafah, Asyura).
- **Child profiles** and **memorisation** (Hafalan): per child, per surah (114, bundled), status and verses,
  date, teacher note.
- **Daily checklist** (Mutaba'ah): items chosen by the family, per member per day, 7-day recap.
- **Zakat**: calculators for maal (nisab entered by hand from the current gold price), profession, fitrah,
  prefilled from `money` wallets and assets when that module is on.

### 4.8 Assistant and AI apps (`ai`, off by default)

Two ways in, sharing one set of operations:

- **AI apps through MCP.** Every family plugin declares its operations in `tools.ts` (`money.addEntry`,
  `money.listEntries`, `house.addShoppingItems`, `house.addRecipeToShopping`, `agenda.addEvent`, ...), served by the
  starter's `mcp` plugin. A member connects Claude, ChatGPT, or another MCP client from their profile
  ("Hubungkan aplikasi AI", the starter's page) and approves read or read-and-write access. No key in the app and
  no model cost for the family beyond their own subscription. Tools of a turned-off module are not offered.
- **Asisten in the app.** A chat screen (Lainnya → Asisten, and a "Tanya Asisten" card on Beranda) adapted from
  `usecase/ai-agent-meal-helper`:
  - Plugin `ai` holds the provider settings in `/admin/settings`: base URL of an OpenAI-compatible API (tool
    calling required, image input for photos), API key (an encrypted setting, readable only by the backend),
    model, answer token limit, context window, retries. Empty by default; without them the screen says the
    assistant is not set up and links admins to the settings.
  - A `Chat` Durable Object per member keeps that member's chat history in its own storage and runs the agent
    (`@earendil-works/pi-agent-core`). Progress streams to the browser; a turn finishes and is saved even if the
    browser closes. One turn at a time per member (a second answers 409). A session ends after 6 hours without
    a message. Images are not kept in history. Deleting an account erases its chat (`userDeleted`).
  - The agent's tools are the same `tools.ts` operations, called with the member's own identity, so every rule
    applies unchanged: module switches, roles, personal wallets, the couple module, `version` checks.
  - Attachments (up to 4 photos per message, resized in the browser): a receipt becomes an expense, a recipe
    page becomes a recipe. Photos go to R2 under `ai/<id>`.
- **Behaviour.** The assistant makes the changes asked for without asking first, except deleting anything the
  member did not name, which it confirms. Each reply lists what it created or changed as cards linking to the
  record; a created record has "Batalkan" (deletes it, with the usual `version` check). Its writes go through the
  normal write methods, so realtime (4.2) and Aktivitas work as for any change; Aktivitas marks them
  "lewat Asisten". It replies in the member's language and keeps replies short.
- **Privacy.** A member's chat is visible only to that member. The settings page and the chat screen state that
  messages and photos are sent to the provider the admin chose.

### 4.9 `assets` (Aset)

One place for what the family owns and what each thing asks of them: taxes, servicing, warranties, documents, and
its value. It replaces the asset list once planned in `money` and the inventory and maintenance lists once
planned in `house`. Shared by every member, like the other modules.

On by default; the admin turns it off in Pengaturan rumah (`family.modules.assets`) and each member can hide it
from their own menu (section 4). Turned off, it keeps its data; its screens, Beranda card, calendar items,
reminders, and tools disappear, and net worth in `money` counts wallets and debts only.

- **Asset**: name, kind (Kendaraan, Properti, Elektronik, Perabot, Emas & perhiasan, Investasi, Lainnya), an
  identifying number (plate, serial number, NOP of a property; free text), location (room), used by (a member or
  the family), purchase date and price, photo, notes. A vehicle also has its odometer (km).
- **Value**: current value entered by hand; each change is kept with its date (value history). The sum of active
  assets is what `money` counts in net worth (4.3). No live prices (non-goal).
- **Warranty**: end date, where to claim, the warranty card among the documents. Shown as active, ending within
  30 days, or ended; ending dates go to Beranda and the calendar.
- **Documents** (Dokumen): photos or PDFs of the STNK, BPKB, land certificate, SPPT PBB, insurance policy, warranty
  card, purchase receipt; each with a name and an optional expiry date (a policy). Stored in R2 under
  `assets/<id>`.
- **Schedules** (Jadwal): what an asset needs again and again, of kind Perawatan, Pajak, Asuransi, or Lainnya:
  title, every N months (0 = once), for a vehicle also every N km (whichever comes first), next due date and
  km, estimated cost, reminder days before (default 7). When an asset is added the app suggests schedules for its
  kind (a vehicle: annual STNK tax, five-yearly plate and STNK renewal, regular service, insurance; a property:
  PBB; an air conditioner: cleaning); the member ticks the ones to add. Nothing is added unasked.
- **Done** (Selesai): marks a schedule done on a date, with cost, odometer (vehicle), note, and a receipt photo.
  It writes a history record, moves the next due date by the interval from the date it was done (and the next km
  from the odometer given), updates the asset's odometer, and, when `money` is on and a wallet is chosen, records
  the cost as an expense in the same write (category Transport for a vehicle, Rumah & tagihan otherwise, changeable).
  A schedule done once is removed after its record is written.
- **History** (Riwayat): records of what was done (date, kind, title, cost, odometer, workshop or place, note,
  photo), also added by hand for anything unscheduled (a repair, a warranty claim). Total cost per year per asset.
- **Letting go** (Lepas aset): sold, given away, broken, or lost, with a date and, when sold, the price (recorded as
  income through `money` if a wallet is chosen). The asset leaves the active list and net worth; its history
  stays and can be shown. Deleting an asset (second confirmation names what goes with it) removes its schedules,
  history, and files.
- **Beranda** card "Aset perlu diurus": schedules overdue or due within 30 days (or within 500 km), and warranties
  ending within 30 days, each with "Selesai". **Agenda** shows schedule due dates and warranty ends read-only.
  Reminders go through `family_jobs` (4.1): N days before, on the day, and weekly while overdue.
- **Assistant and MCP** tools: `assets.list`, `assets.get`, `assets.add`, `assets.update`, `assets.addSchedule`,
  `assets.markDone`, `assets.addRecord`, `assets.listDue` ("pajak motor sudah dibayar 285 ribu" marks the tax done
  and records the expense; "kapan servis motor?" answers from the schedule).

## 5. Data and rules

- Routes pass the session's user id; `server.ts` applies the few per-user rules (personal wallets, couple
  module, own preferences). Everything else is shared by every signed-in account, as in catatbareng.
- Write methods check that their module is enabled before writing, with no `await` in between.
- Amounts: positive safe integers in rupiah; direction comes from the entry type.
- Edits carry `version`; a stale edit or delete answers 409 "Data sudah diubah anggota lain. Muat ulang."
- Dates are calendar dates (`YYYY-MM-DD`) in the family timezone; times are UTC ISO strings.
- Names: tables `family_*`, `money_*`, `house_*`, `assets_*`, `agenda_*`, `couple_*`, `worship_*`; migrations
  `<plugin>_NNNN_<what>`; RPC methods prefixed with the plugin name (`moneyCreateEntry`, `houseCompleteChore`).
- Files (receipt and asset photos, asset documents, journal pictures) live in R2 (`FILES`, created by the installer as
  `<worker-name>-files`), keys `<plugin>/<id>`, served only through an authenticated route. Images are resized
  in the browser before upload (≤ 1600 px, JPEG/WebP, ≤ 2 MB).
- Live updates: see 4.2.
- Every operation a member can do on a screen is also a tool in its plugin's `tools.ts` (docs/plugins/SPEC.md),
  calling the same RPC methods after the same `contract.ts` validation. The assistant and MCP use only these.

## 6. Screens

Mobile-first, `areas: 'combined'`, `mobileNav.primary`: Beranda, Uang, Rumah, Agenda; "Lainnya" holds Aset, Berdua,
Asisten, Ibadah, Aktivitas, and, for admins, Anggota, Pengaturan rumah, Backup. `home` and `notes` are disabled; `family`
serves `/` (a short public page with the family name and a "Masuk" button) and `/app`.

Every record (entry, bill, chore, shopping item, stock item, event, recipe, menu slot, asset, asset schedule, asset
history record) opens an edit sheet from its
row: save, or delete with a second tap to confirm. Items shown read-only from another module (a bill on the
calendar) say where to change them. A stale save or delete answers 409 and the sheet reloads the current values.

The interactive prototype in `docs/family/prototype/index.html` (sample data, no backend) is the UX reference for
these screens. When it and this spec disagree, this spec wins; fix the prototype.

## 7. Installing and upgrading

- `src/project/installer.json`: Indonesian title and description for the installer catalog.
- Secrets: the starter's (`AUTH_PEPPER`, `SETTINGS_KEY`, `SETUP_CODE`), all generated by the installer. No
  project secret in v1.
- Bindings: `DB` (Durable Object `FamilyDb`), `CHAT` (Durable Object `Chat`, per member), `FILES` (R2).
- The AI provider key is a setting entered by the admin after install, not an installer secret.
- Upgrades come from new tags `family/vX.Y.Z`; migrations are append-only so an old database upgrades in place.
- Free plan: keep the bundle under the free script size (the release workflow checks it); the `adhan` library and
  the city and surah lists are small.

## 8. Constraints and known limits

- **iOS:** no App Store build; iPhone users install the PWA. Push only from the installed PWA; reminders also show
  in-app.
- **No email sending in v1**: a forgotten password is reset by an admin (starter flow) or avoided with Google login.
- The assistant's quality and cost depend on the provider and model the family chooses; a model without tool
  calling cannot be used, one without image input cannot read photos. Waiting on the provider does not count
  toward the Worker's CPU time.
- Prayer times are computed, not fetched; small differences from Kemenag's published table (±1–2 minutes) are
  expected and stated in the UI.
- Each family maintains its own install: upgrades are not automatic; the app shows when a newer release exists
  only if the installer offers that (not in v1).

## 9. Open questions (owner of the decision: the user)

None open. Decided on 2026-12-02: the product is named "Keluarga Kita"; `worship` comes after the first release.

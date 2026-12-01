# Rumah Kita: specification

Status: draft, 2026-12-02. "Rumah Kita" is a working name (`appName` in `src/project/config.ts`).

## 1. What it is

A shared household app for a couple or a family: money, bills, chores, meals, stock, schedules, and a little
time for each other, in one place. Every member signs in with their own account and sees the same family data.

It is sold to many families from one deployment (one domain, one Worker, one `Db`). A family pays once for
lifetime access after a short trial.

### Reference products (behaviour only)

Studied on 2026-12-02: seruma.app (money + family agenda + couple), ahluna.app (the same, plus Muslim worship
and children's Qur'an memorisation), rumiq.id (household operations: chores, meals, kitchen stock, inventory).
Read them for flows and scope only. **Copy no text, card prompts, recipes, images, names, or styles.** Every
piece of content (conversation cards, recipes, checklists, category names) is written for this project.

### Goals

- One family = one isolated data set; members never see another family's data.
- Mobile-first, installable PWA; works on a phone browser without a store.
- Each module can be turned on or off per family, and hidden per member.
- Manual payment (QRIS/transfer + proof, verified by an operator) with no payment gateway in v1.

### Non-goals (v1)

- Native iOS/Android apps (a Play Store TWA may follow; App Store is out, see 9).
- Payment gateways, automatic billing, monthly plans.
- Live prices of gold, stocks, or mutual funds (values are entered by hand).
- Google Sheets sync, OCR of receipts, AI assistant (later phases, see PLAN).
- Multiple currencies. Everything is whole rupiah (`INTEGER`).
- Languages other than Indonesian.

## 2. People and roles

| Who | Code | UI | What they may do |
|---|---|---|---|
| Operator | `users.role = 'admin'` | Pengelola | Runs the service: verifies payments, sees families' plan status (never their records), settings. Starter admin. |
| Family owner | `family_members.role = 'owner'` | Pemilik | Everything in the family, plus invite/remove members, modules, payment, delete the family. Exactly one per family. |
| Family member | `family_members.role = 'member'` | Anggota | Reads and writes every enabled module of their family. |

- An account belongs to **at most one family** in v1 (`family_members.user_id` unique). Joining another family
  means leaving the current one first.
- Children do not get accounts. A parent records their data (child profiles, see 5.6).
- A family has at most **6 accounts** (owner + 5), setting `family.maxMembers`.

## 3. Accounts, families, and invitations

- Sign-in is by email (`login: 'email'` in `src/project/config.ts`). The `family` plugin adds the `email` column
  after `auth`, as the starter documents. Public signup (`auth.publicSignup`) is on; Google login is optional.
- After the first sign-in, an account without a family sees **Mulai**: "Buat rumah baru" (name, timezone default
  `Asia/Jakarta`) or "Gabung dengan kode/link".
- **Invitations:** the owner creates one link per person (`/gabung/<token>`, 7 days, single use, revocable).
  The page offers "Bagikan ke WhatsApp" (`https://wa.me/?text=...`) and "Salin link". Opening it signed out leads
  through signup/login and back. A full family refuses the join with "Rumah ini sudah penuh".
- **Leaving / removal:** a member may leave; the owner may remove a member. The member's past entries stay,
  shown with the name they had (`created_by` keeps the id; a snapshot name column covers removed accounts).
- **Ownership transfer:** the owner may hand ownership to another member. An owner cannot leave without doing so,
  unless they are the last member, in which case leaving deletes the family (confirm with the family name).
- **Self-service account deletion** (Profil → Hapus akun, password required). Same rule as leaving. The
  starter's `userDeleted` hook removes R2 objects the account uploaded.

## 4. Access, trial, and payment

### 4.1 Plan state (per family)

`families.plan`: `trial` | `lifetime`. `families.trial_ends_at` = creation + `family.trialHours` (default 72).

| State | Read | Write | Export |
|---|---|---|---|
| Trial running | ✔ | ✔ | ✔ |
| Trial over, unpaid (`locked`) | ✔ | ✘ "Masa coba habis. Aktifkan akses seumur hidup untuk lanjut mencatat." (HTTP 402) | ✔ |
| Lifetime | ✔ | ✔ | ✔ |

Data is never deleted because a trial ended. The write check sits in `server.ts`, in the same synchronous block as
the write (`assertCanWrite(sql, familyId)`), never only in the UI.

### 4.2 Payment claim (manual)

1. Owner opens **Aktifkan**: price (`family.priceLifetime`, default Rp89.000), the operator's QRIS image and bank
   account (settings; the QRIS image lives in R2), and a unique amount (price + a 3-digit code from the claim id)
   so the operator can match transfers.
2. Owner submits: sender name, method (QRIS / transfer), optional note, proof image (JPEG/PNG/WebP, ≤ 2 MB,
   `upload = { maxSize }`, stored in R2 `FILES` under `claims/<family_id>/<claim_id>`).
3. Operator sees **Pembayaran** (admin): pending claims with proof, family name, owner email, unique amount.
   Approve → `families.plan = 'lifetime'`, `paid_at`; reject → reason shown to the owner, who may submit again.
4. One pending claim per family at a time. Every decision records operator id and time.

Later (PLAN phase 8): automatic confirmation through `usecase/qris-bridge`.

## 5. Modules

Each module is its own plugin so a project can disable it, and has a per-family switch (`family_modules`)
toggled by the owner, plus a per-member "show in my menu" preference. A turned-off module keeps its data;
its routes answer 404 for that family while off.

### 5.1 `family` (core, always on)

- Families, members, invitations, plan and claims (2–4).
- **Beranda** (`/app`): "Hari ini" — budget left this month, bills due in 7 days, today's chores for me,
  today's menu, upcoming events and special dates, low-stock items, prayer time if Ibadah is on. Each card comes
  from the module that owns the data (a read method per module, joined in the route).
- **Quick add** (floating button): one sheet with tabs Pengeluaran, Pemasukan, Tugas, Belanja, Tagihan, Agenda.
- **Activity** ("Aktivitas"): the last 50 changes in the family, "Rina mencatat Belanja Rp124.000".
- **Reminders and jobs:** the only `alarm` owner. Table `family_jobs (id, family_id, kind, run_at, payload,
  attempts)`. Modules insert jobs through a helper from `family/jobs.ts` in the same transaction as their write;
  the alarm runs due jobs by `kind` through a static map and re-arms for the next `run_at`.
- **Notifications:** Web Push (VAPID; secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`). Subscriptions per device in
  `family_push_subscriptions`. Each member chooses which kinds they get (bills, chores, partner's entries, events).
  On iPhone push works only from the installed PWA (iOS 16.4+); the settings page says so. Without push, the
  in-app bell (unread list) still works.
- **Privacy:** "Sembunyikan nominal" per member (client-only, amounts shown as `Rp •••`).
- **Export:** full family backup as JSON and transactions as CSV, for the owner, at any plan state.

### 5.2 `money` (Uang)

- **Wallets** (Dompet): cash, bank, e-wallet, credit card; opening balance; balance = opening + entries.
  Personal wallets (visible to their owner only) vs shared wallets (default).
- **Categories** (Kategori) with one level of sub-category, income or expense; archived, never deleted when used.
  Seeded with a short default list written for this project.
- **Entries** (Transaksi): income, expense, transfer between wallets (a transfer is neither income nor expense;
  cash withdrawal is a transfer). Date, amount, wallet, category, note, who recorded it. Optional photo of the
  receipt (R2), no OCR in v1.
- **Budgets** (Anggaran): monthly amount per category; warning at 80% and 100%; month = calendar month in the
  family timezone.
- **Allocations** (Pos): optional split plan for income (e.g. 50% kebutuhan, 30% tabungan...) applied to an
  income entry with one tap, producing transfers.
- **Recurring bills** (Tagihan): name, amount (fixed or estimated), due day, wallet, category, reminder days
  before. "Bayar" records the expense and marks the period paid. Overdue list on Beranda.
- **Debts & receivables** (Utang & Piutang): counterparty, principal, schedule, payments; installment calculator
  (flat, annuity, flat margin/murabahah), tenor table shown before saving.
- **Savings goals** (Tabungan): target, due date, monthly need computed; deposits are transfers to a goal wallet.
- **Assets** (Aset): name, kind (gold, fund, stock, property, vehicle, other), value updated by hand with history.
  **Net worth** (Neraca) = wallets + assets − debts.
- **Reports** (Laporan): monthly cash flow for 6 months, spending by category, by member, budget vs actual.

### 5.3 `house` (Rumah)

- **Chores & routines** (Tugas): title, assignee (a member or "siapa saja"), repeat (none, daily, weekly days,
  monthly day), due time, done by whom and when. "Adil" view: done count per member this week.
- **Meal plan** (Menu): calendar of breakfast/lunch/dinner per day; pick a recipe or free text.
- **Recipes** (Resep): title, portions, ingredients (name, qty, unit), steps. Seeded with ~10 recipes written for
  this project; families add their own. "Masukkan bahan ke belanja" adds missing ingredients to the list.
- **Shopping list** (Belanja): items with qty and who added them; checking items off and pressing "Selesai belanja"
  records one expense (amount entered, wallet chosen) through `money` when that module is on.
- **Kitchen stock** (Stok): item, qty, unit, minimum, expiry date; low stock and expiring-in-3-days on Beranda;
  "Tambah ke belanja".
- **Home inventory** (Inventaris): room, item, notes, photo, warranty end date (warranty reminder).
- **Maintenance** (Perawatan): vehicle service, AC cleaning, water tank, etc.: interval (days or km), last done,
  next due, cost recorded as an expense.
- **Emergency** (Darurat): a list of important numbers and notes (PLN, PDAM, hospital, family doctor), one tap to
  call (`tel:`). No location sharing in v1.

### 5.4 `agenda` (Agenda)

- **Calendar** (Kalender): family events (title, date/time or all day, who, repeat, reminder), month and list views,
  conflict hint when two events of the same member overlap.
- **Special dates** (Hari spesial): birthdays and anniversaries, yearly reminder, age/years shown.
- Bills, chores, maintenance, and meal entries appear on the calendar read-only (from their modules).

### 5.5 `couple` (Berdua)

- **Conversation cards** (Kartu obrolan): decks of prompts written for this project (e.g. "Kenangan", "Mimpi",
  "Keuangan", "Ringan"); draw one, mark as discussed, add a note. Only the two accounts chosen as the couple see it.
- **Quality time**: log moments (date, what, optional photo); Beranda shows "x hari sejak terakhir berdua".
- **Journal** (Jurnal): shared family entries with date and photo.

### 5.6 `worship` (Ibadah, optional)

- **Prayer times** computed in the browser with the `adhan` library, Kemenag parameters (Fajr 20°, Isha 18°),
  city chosen from a bundled list of Indonesian cities with coordinates (no network call). Countdown on Beranda.
- **Hijri date** via `Intl.DateTimeFormat('id-u-ca-islamic-umalqura')`, with a note it may differ by 1–2 days
  from the Kemenag announcement; sunnah fasting days (Monday/Thursday, ayyamul bidh, Arafah, Asyura).
- **Child profiles** and **memorisation** (Hafalan): per child, per surah (114, bundled), status and verses,
  date, teacher note.
- **Daily checklist** (Mutaba'ah): items chosen by the family, per member per day, 7-day recap.
- **Zakat**: calculators for maal (nisab entered by hand from the current gold price), profession, fitrah,
  prefilled from `money` wallets and assets when that module is on.

## 6. Data and rules

- Every table of a module has `family_id INTEGER NOT NULL REFERENCES family_families(id) ON DELETE CASCADE`.
- **Every read and write method takes `userId`**, never a family id from the client. `server.ts` resolves the
  family with `familyOf(sql, userId)` (from `family/access.ts`) inside the same synchronous block, and every
  query filters by that family. A record of another family answers like a missing one (404).
- Write methods also call `assertCanWrite` (plan state, module enabled) before writing, without an `await` in
  between.
- Amounts: positive safe integers in rupiah; direction comes from the entry type.
- Edits carry `version`; a stale edit or delete answers 409 "Data sudah diubah anggota lain. Muat ulang."
- Dates are calendar dates (`YYYY-MM-DD`) in the family timezone; times are UTC ISO strings.
- Names: tables `family_*`, `money_*`, `house_*`, `agenda_*`, `couple_*`, `worship_*`; migrations
  `<plugin>_NNNN_<what>`; RPC methods prefixed with the plugin name (`moneyCreateEntry`, `houseCompleteChore`).
- Files (receipts, proofs, photos) live in R2 (`FILES`), keys `<plugin>/<family_id>/<id>`, served only through an
  authenticated route that checks the family. Deleting a family deletes its objects (a `family_jobs` cleanup job).
- Live updates: one hibernating WebSocket per open app, tagged with the family; `afterWrite` sends
  "changed: <module>" to the family's sockets only, never record contents; the client refetches.

## 7. Screens

Mobile-first, `areas: 'combined'`, `mobileNav.primary`: Beranda, Uang, Rumah, Agenda; "Lainnya" holds Berdua,
Ibadah, Anggota, Pengaturan rumah, Aktivitas. Operators additionally see Pembayaran and Keluarga under Pengelolaan.
`home` and `notes` are disabled; `family` serves `/` (landing page with pricing) and `/app`.

The interactive prototype in `docs/family/prototype/index.html` (sample data, no backend) is the UX reference for
these screens. When it and this spec disagree, this spec wins; fix the prototype.

## 8. Settings (operator)

| Key | Default | Meaning |
|---|---|---|
| `family.trialHours` | 72 | Trial length for a new family. |
| `family.maxMembers` | 6 | Accounts per family, owner included. |
| `family.priceLifetime` | 89000 | Lifetime price in rupiah. |
| `family.bankAccount` | "" | Bank, number, and name shown on Aktifkan. |
| `family.qrisImage` | none | QRIS image (R2 key), uploaded on the settings page. |
| `family.supportWhatsapp` | "" | Number for "Hubungi admin" links. |

## 9. Constraints and known limits

- **One `Db` for every family.** SQLite in one Durable Object (10 GB, single-threaded) is ample for thousands of
  families with these record sizes. If it ever is not, the escape is one Durable Object per family; the
  `userId → family` rule keeps that move contained. Not before it is needed.
- **iOS:** an App Store build of a web wrapper is likely refused (guideline 4.2), and digital access sold outside
  In-App Purchase breaks 3.1.1. iPhone users install the PWA.
- **Push on iPhone** only from the installed PWA; reminders must also show in-app.
- **No email sending in v1**: password reset is by the operator (starter flow) or Google login. Email (Cloudflare
  Email Sending) is a later phase.
- Prayer times are computed, not fetched; small differences from Kemenag's published table (±1–2 minutes) are
  expected and stated in the UI.

## 10. Open questions (owner of the decision: the user)

1. Final product name and domain.
2. Trial: 72 hours (spec default) or Rumiq-style 30 minutes, or 7 days?
3. Price, and whether a monthly plan is wanted later.
4. Is `worship` in the first release or after?
5. Who is the operator at launch (one admin account, or several)?

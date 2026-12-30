# Ruang Tim: spec

Branch `usecase/ruangtim`, Worker name `ruangtim` (working name; `bun run init-project` sets the final one before the
first deploy). A virtual office for one company: tasks on Kanban boards plus the team's communication (group chat,
direct messages, announcements, schedules, recurring check-in questions, documents and files), with performance
reports and an activity log. Built on the starter as one plugin, `src/features/ruangtim/`. Each company runs its own
Worker, installed through the web installer like the other use cases.

**The product idea follows Cicle** (cicle.app, explored on 18 November 2026: the web app with a dummy company, the
landing page and FAQ, api-docs.cicle.app, and the transcripts of the official tutorials "Demo Best Practice", "Firma
Arsitektur", "Yayasan NGO", and "Tugas Berulang"). The exploration notes are in `~/cicle-report/` on the author's
machine, not in this repository. **The visual design, copy, and code are our own.**

## Licence boundary

Cicle is proprietary (PT Bit Aplikasi Masa Depan). Therefore:

- Copy no code, markup, styles, copy text, illustrations, icons, sticker sets, or screenshots from Cicle. Reimplement
  behaviour from this spec.
- Never use the names or branding "Cicle" or "Mincle" in the product, its pages, or its strings.
- Generic product terms (Kanban, list, card, checklist, announcement, check-in question) are free to use.

## Decisions

| Topic | Decision |
|---|---|
| Tenancy | **One company per Worker.** No company switcher, no company creation screen after setup, no subscriptions, seat billing, or platform fees. The database is the starter's single Durable Object `main`. |
| Accounts | Sign in by email (`login: 'email'`, `passwordMinLength: 8`). People join through an **invitation link**. Public signup stays hidden (`'auth.publicSignup': { hidden: true }`). |
| Roles | Five company roles (Super User, Administrator, Manager, Kontributor, Anggota) with overrides per team and per item. See "Access". The starter's `admin`/`member` role is derived from the company role. |
| Rooms | Every room is a **team** with a `kind`: `hq` (exactly one, everyone is a member), `team` (a permanent division), `project` (temporary or cross-division; archived when done). They differ only in grouping, defaults, and copy. |
| Features per room | Tugas, Chat Grup, Pengumuman, Jadwal, Pertanyaan, Dokumen & File, plus Ringkasan. Each can be turned off per room. |
| Rich text | TipTap (MIT) in the browser. Stored as **TipTap JSON**, validated on the server against a node and mark allowlist (no raw HTML is ever stored or rendered), with a plain-text copy for search and previews. |
| Files | R2 bucket `FILES`, private. Uploaded through `upload` routes, downloaded through an authenticated route that checks access. Default limit 25 MB per file (setting, at most 95 MB because of the Workers request body limit). |
| Realtime | One WebSocket per open tab to `Db`, tag `ruangtim`. Sockets only **receive** short change events. Every write goes through an HTTP route and a `write(...)` RPC method (the WebSocket hooks must not write). |
| Background work | The plugin owns the Durable Object `alarm`: one scheduler for recurring cards, check-in questions, schedule reminders, auto-closing announcements, due-date reminders, and cleanup, driven by the table `rt_jobs`. |
| Email | **None until phase 5.** Invitations are links an admin copies or shares through WhatsApp. Phase 5 adds email through the starter's `mail` plugin (own SMTP server), behind its settings; the links stay. |
| Push notifications | In-app notifications from phase 2 (bell + WebSocket). Web Push in phase 5. |
| Time zone, language | One company time zone (setting, default `Asia/Jakarta`); timestamps stored as UTC milliseconds. Indonesian UI. |
| Scale | Small and medium companies: up to about 150 accounts, 50 rooms, and a few hundred chat messages per hour. Not a SaaS for many companies. |
| Instant UX | **Scope approved by the user on 2026-12-16:** UX-1 through UX-5 below. Online writes, offline reading as before. No offline write queue. |

## Vocabulary

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| company | Perusahaan | The one tenant of this Worker. Its name and logo are settings. |
| room (`rt_rooms`) | Ruang (HQ / Tim / Proyek) | A team or project room with its members and features. |
| board, list, card | Papan, List, Tugas | Kanban: a room has one board; lists hold cards. |
| done list | List selesai | A list whose `kind` is `done`: its cards count as finished in reports. |
| post | Pengumuman | An announcement or a discussion thread in a room. |
| event | Jadwal | A calendar event in a room, possibly repeating. |
| check-in | Pertanyaan | A question sent on a schedule; members answer it. |
| doc, folder, file | Dokumen, Folder, Berkas | Items in a room's "Dokumen & File". |
| comment | Komentar | A comment on a card, post, event, check-in answer, or doc. |
| cheer | Cheers | A short reaction ("Oke", "Siap", an emoji) on a comment, message, card, post, or doc. |
| direct chat | Pesan pribadi | A one-to-one conversation outside rooms. |

## Access

### Company roles

Stored in `rt_members.role`. The starter's `users.role` follows it: `admin` for Super User and Administrator,
`member` for the rest. Only `server.ts` of the plugin writes either value, in one transaction.

| Role (code) | UI | Can |
|---|---|---|
| `owner` | Super User | Everything, including deleting the company data ("Zona bahaya" in Pengaturan). Exactly one. Transfers the role to another person. |
| `admin` | Administrator | Everything except the company danger zone and transferring Super User. Sees every room even when not a member. Billing does not exist. |
| `manager` | Manager | Creates rooms, invites people, manages members and access **of the rooms they belong to**. Sees only those rooms. |
| `contributor` | Kontributor | Like Manager inside the rooms they belong to, but cannot create rooms or invite people to the company. |
| `member` | Anggota | Works inside the rooms they belong to: creates and edits their own cards, posts, events, docs, comments. Cannot manage rooms or people. |

The first account (from `/setup`) becomes `owner`. Accounts from invitations get the role the invitation names
(default `member`; only `owner` and `admin` may invite as `admin`).

### Three layers

```
company role (rt_members.role)
   └─ overridden per room   (rt_room_members.role, nullable)
        └─ overridden per item (rt_item_access.role, for one card, post, event, check-in, or doc)
```

`effectiveRole(userId, room, item?)` returns the innermost value that is set. `owner` and `admin` are never lowered
by an override (they keep full access everywhere); an override can raise or lower the three other roles.

**Item overrides** (phase 4): one person's role on one card, post, event, check-in, or doc ("Akses" in the card sheet
and in the item's menu).

- They change what the person may **do** with that item (edit, archive, move a card, delete others' comments and
  answers on it, manage its files), never what they **see**: seeing still needs the room, and a secret item still
  needs being on it. Search, Aktivitas, reports, and notifications are therefore unchanged by them.
- Set by someone whose effective role on the item allows managing room members (Kontributor and up), with the same
  limits as room roles: never themselves, never Super User or Administrator, never a role above their own, never
  someone currently above them. Only for members of the item's room; "Ikuti peran ruang" removes the override.
- Dropped when the person leaves the room, and for people not in the target room when a card moves to another room.
  Copies (Salin, Ulangi) never carry them. Each change is an activity line ("mengubah akses Budi di tugas *Denah*
  menjadi Kontributor").

### Permission matrix (effective role in a room or on an item)

| Action | owner/admin | manager | contributor | member |
|---|---|---|---|---|
| See a room they do not belong to | ✓ | | | |
| Create a room | ✓ | ✓ | | |
| Rename, configure features, archive a room | ✓ | ✓ | ✓ | |
| Add or remove room members, change their room role | ✓ | ✓ | ✓ | |
| Invite people to the company | ✓ | ✓ | | |
| Create cards, posts, events, docs, check-ins | ✓ | ✓ | ✓ | ✓ |
| Edit or archive **any** item in the room | ✓ | ✓ | ✓ | |
| Edit or archive **their own** item | ✓ | ✓ | ✓ | ✓ |
| Move a card between lists | ✓ | ✓ | ✓ | ✓ (cards they belong to) |
| Create, rename, reorder, archive lists | ✓ | ✓ | ✓ | |
| Comment, cheer | ✓ | ✓ | ✓ | ✓ |
| See secret items they are not on | ✓ | | | |
| Performance report of others | ✓ | ✓ (their rooms) | | |
| Company settings, backup, API keys of the company | ✓ | | | |

### Secret items

Cards, posts, events, check-ins, and docs have `secret` (UI "Rahasia"). A secret item is visible only to its members
(assignees, recipients, participants) and to `owner`/`admin`. Toggling it asks for confirmation and states who will
see the item afterwards; the toggle never saves on one click.

### Visibility rules

- A user sees a room when they are a room member, or when their company role is `owner`/`admin`.
- An item answers 404 to a user who cannot see it (README: ownership is checked in `server.ts`).
- Search, notifications, activity, reports, the calendar feed, and the API apply the same rules.

## Navigation

`areas: 'combined'`; `home` and `notes` are disabled; the plugin serves `/`, `/app`, and `/admin`. The starter's
`/admin/users` page and `/api/admin/users` routes are replaced by the plugin's member management
(`replace` in `src/project/config.ts`); Pengaturan and Backup stay.

Rule: **any room and any feature is at most two clicks from anywhere.** The plugin replaces the `/app` layout
(`layout` in `client.ts`, `starterStylesheet` in `src/project/head.tsx` where needed) so the sidebar can list rooms,
which static `nav` entries cannot. Admin pages under "Pengelolaan" keep the starter's layout.

Desktop sidebar:

```
⌂ Beranda                      /app
✓ Tugas Saya                   /app/tugas-saya
✉ Pesan                 (3)    /app/pesan
📅 Jadwal Saya                  /app/jadwal
─ Ruang favorit ─
  ★ Desain              •      (unread dot)
  ★ Proyek Bu Sari
─ Terakhir dibuka ─            (up to 5, not favorites)
  Finance
  Semua ruang →                /app/ruang
─ Untuk pemimpin ─             (owner, admin, manager)
  Laporan                      /app/laporan
  Aktivitas                    /app/aktivitas
─ Pengelolaan ─                (owner, admin; starter pages + Anggota)
  Anggota · Pengaturan · Backup
```

"Terakhir dibuka" keeps its order while the page is open: clicking a listed room only moves the highlight. A room
opened from elsewhere enters at the top and the one opened longest ago leaves; a page load sorts by most recent.

Phone (under 768 px): a bottom navigation replaces the sidebar.

```
[⌂ Beranda] [▦ Ruang] [ + ] [✉ Pesan] [☺ Saya]
```

**+** opens Quick create; **Saya** holds Tugas Saya, Jadwal Saya, notifications, Laporan (leaders), Rapor saya,
account settings, and Pengelolaan (admins).

Top bar: global search ("Cari apa saja…", `/` to focus), the notification bell with its unread count, the online
indicator of the WebSocket, and **+ Buat** on desktop (`N`).

## UX principles

People arrive from WhatsApp groups and spreadsheets. Small things must feel as quick as WhatsApp; work must still end
up in the right place. Cicle's weak points seen during the exploration (deep navigation, features hidden behind
"3 lagi…", tours on every visit, one-click secret toggles) are design inputs.

1. **Two clicks to anything** (Navigation above). Every enabled feature of a room is a visible tab; unused features
   are turned off in room settings, never tucked into a "more" menu.
2. **One place for "what needs me".** Beranda lists actionable items from every feature, each with its action in
   place (reply, answer, cheer, open).
3. **Work leaves chat easily.** Any chat message becomes a task or an announcement in two taps, linked both ways.
4. **Create from anywhere.** One Quick create for tasks, announcements, events, and documents.
5. **Context stays visible.** A card opens in a sheet beside its board; switching cards keeps the board.
6. **Same footer everywhere.** Every card, announcement, event occurrence, check-in answer, and document ends with
   the same block: Komentar · Cheers · Dilihat oleh.
7. **Undo over confirm.** Reversible actions (archive, move within a room, mark done) act at once with an "Urungkan"
   toast for 8 seconds. Confirmation dialogs only for what cannot be undone or changes who can see something
   (delete, Rahasiakan, move to another room, remove a member).
8. **Teach once.** Tips show once per person (`rt_user_prefs.tipsSeen`) and stay reachable from Bantuan. Empty states
   give one real example and one button.
9. **Phone first for members, desktop first for leaders.** Members mostly read, answer, comment, and move their own
   cards; leaders plan and review on a wide screen. Every member action works one-handed on a phone; status changes
   never require drag and drop.

## Instant UX

These acceptance checks cover the existing screens, not a replacement for product phases 1–5. Timing targets are
for the first visible response on the device, not the time it takes the server to save. A pending change is not
proof of success. Confirm sensitive actions as above; wait for the server before showing a change to access,
visibility, cross-room moves, invitations or permanent deletion as successful.

| Check | Observable result | Proof |
|---|---|---|
| TC-UX-01 | Ticking a checklist item does not reload people or conversations. Sending a chat does not reload the board. Related counts and a second authorized tab converge, even after a missed event and reconnect. | Browser, network log |
| TC-UX-02 | Logout, account change or confirmed access loss removes affected previews and pending state. Late responses cannot restore them. Offline reading shows only the permitted saved copy, never a pending write. | Browser, production preview |
| TC-UX-03 | Checklist ticks and progress, same-room moves/status, dates, labels, ordinary assignments and archive/restore update locally before the response. A rejection corrects the affected item, explains the failure and preserves other edits. The existing 8-second “Urungkan” works even if pressed before acknowledgement. | Browser |
| TC-UX-04 | Returning to a cached board shows it without a loading page. Opening a card immediately shows available summary fields and a close control, then details and comments. Preparing a link never marks it read or seen. A denied detail replaces the preview with the access error. | Browser |
| TC-UX-05 | Chat Grup, Pesan pribadi, comments and replies show a local pending entry and free the composer immediately. “Mengirim…” becomes a confirmed entry or “Gagal mengirim” with “Kirim ulang” for retryable failures. A late response never clears the next draft. Going offline does not schedule a send on reconnect. | Browser |
| TC-UX-06 | Retrying the same send after a lost response creates one entry and one set of side effects. Two intentional identical sends remain distinct. Access is checked on every attempt. | Worker API and browser |
| TC-UX-07 | Cheers and notification read state update the item and counts at once, reconcile with live updates and recover on failure without double counting. | Browser |
| TC-UX-08 | Returning from Chat Grup or closing a sheet restores the board view, filters, scroll and focus. Keyboard and touch both work. Reduced motion removes nonessential transitions without hiding feedback. | Browser |

### Creating records

| Check | Observable result | Proof |
|---|---|---|
| TC-UX-09 | Enter in a board list or checklist accepts a valid name immediately, clears just that draft and keeps focus. Rapid entries (including identical names) stay distinct and ordered. Buat tugas, new lists and checklists expose pending work immediately; no late response clears a later draft. | Browser at 1,000 ms latency |
| TC-UX-10 | A pending row is not a saved record. Failures keep the name and allow safe retry. Replaying the same create ID after a lost response returns the same record only with current access, without repeating side effects. Do not persist or replay pending work on reconnect, logout or access loss. | Worker and browser |
| TC-UX-11 | Other creates, copies and uploads give immediate feedback, prevent accidental repeat submission, and keep a recovery path. Confirm server-created destinations, publishing, files, credentials and membership before reporting success. | Browser and Worker |

## Key flows

### Owner setup (about three minutes)

```
/setup: email + password
  → Nama perusahaan, zona waktu
  → "Tim kamu kerja seperti apa?" (pick one or more)
       ( ) Kerja harian per divisi     ( ) Proyek klien lintas divisi
       ( ) Program / donor             ( ) Persetujuan (cuti, anggaran, request konten)
     → creates HQ, the rooms and lists of the chosen templates, two example cards marked "Contoh"
       (due dates in the coming days, so the first report shows nothing "terlambat")
  → Undang tim: paste names with emails (one per line), pick role and rooms
     → one invitation link per person, each with "Kirim lewat WhatsApp", plus "Salin pesan grup"
       (one message listing everyone's links)
  → Beranda with a dismissible checklist: logo, undang, buat tugas pertama, coba Pertanyaan rutin
```

Every step after the first can be skipped and finished later from the checklist.

### Data contoh (sample data)

Added 2026-12-12. The owner of an empty workspace (only the owner, HQ, no card, no open invitation) may first try the
app with a fictional company, from a row in the setup checklist ("Belum yakin? Coba dulu dengan data contoh").

- Content: "CV Karya Bangun Nusantara", nine colleagues in every role, five rooms (one archived), cards in every stage
  with a month of history (Laporan and Aktivitas have numbers), chats and direct messages, announcements, documents,
  events, check-ins with three weeks of answers, recurring cards. The real owner plays the owner. No files.
- Made in one write inside the Durable Object (`sample.ts`): each step goes through the same parser and server
  function as its API route, as the person who would do it. About 2,100 rows, so no quota warning.
- Sample colleagues (`rt_members.sample = 1`) cannot sign in (their password hash never matches), get no email, and
  cannot become Super User or have their password reset.
- While it is there: a "Data contoh" badge in the top bar of every page, a banner on Beranda for the owner, the setup
  checklist hidden, and invitations held (409 "Hapus data contoh dulu sebelum mengundang tim."). Real people never
  join sample data.
- "Hapus data contoh" (owner only, type `HAPUS`) empties the workspace: every sample person, room but HQ, card, chat,
  announcement, event, check-in, document, file (R2 too), activity, and notification, including what the owner made
  while trying. The owner's account, company profile, logo, HQ with its chat, and the company-wide jobs stay. A test
  makes every new `rt_` table be listed as cleared or kept.
- `bun run seed:demo` makes the same company through the same route; in `bun run dev` only, the colleagues get the
  demo password so every role can be tried.

### Joining by invitation

```
WhatsApp link /gabung/<token>
  → "Rina mengundangmu ke <perusahaan>" · role · rooms
  → nama lengkap + password (or "Sudah punya akun? Masuk")
  → lands in the first room of the invitation (or HQ), with one welcome card:
       1. Kerjakan di Tugas, bukan di chat
       2. Tanya di komentar tempat pekerjaannya
       3. Beri 👍 tanda sudah baca
     [Mengerti] (marks the tip seen)
```

### Chat → task or announcement

```
long-press / hover a message → ⋯ → Jadikan tugas
  sheet: name (from the message, editable) · room (this room) · list (first `todo` list) · members (the sender)
         · due date (optional) → [Buat tugas]
  → the card's description quotes the message with a link back
  → the chat shows a small system line: "Rina membuat tugas *Kirim RAB* dari pesan ini" (link to the card)
```

"Jadikan pengumuman" works the same way (recipients default to the room). Both are available in direct chats too
(the target room is chosen; it must be a room the person belongs to).

### Quick create

```
[+ Buat] / N / bottom-nav +
  ┌──────────────────────────────────────────────────┐
  │ Kirim RAB ke Bu Sari besok 17.00 @budi #RAB      │
  └──────────────────────────────────────────────────┘
  Jenis: Tugas · Pengumuman · Jadwal · Dokumen
  Ruang: Proyek Bu Sari ▾ (last used)   List: Antrean ▾   [Buat] (Enter)
```

Phase 1 ships the dialog with explicit fields. Phase 4 adds parsing of the free text (`quickparse.ts`, pure and
unit-tested): Indonesian dates and times ("besok", "lusa", "Jumat", "25 Des", "17.00"), `@name` → members,
`#label` → labels; parsed parts are shown as chips that can be removed before saving.

Rules (built in phase 4, `quickparse.ts`):

- Dates: "hari ini", "besok", "lusa"; a weekday ("Jumat", "jum'at", "hari Kamis": the next one, today included;
  "Rabu depan": in next week); "minggu depan" (next week's Monday; "minggu ini/lalu" is not a date); "25 Des",
  "3 Januari", "17 agustus 2027" (a passed date without a year means next year); "tgl 25" (this month, or next once
  passed); "25/12", "1/2/27". Only the first date counts; later ones stay in the name.
- Times: "17.00", "17:00", "pukul 14.30", "jam 9", "jam 3 sore", "7 malam", "1 siang". "jam 1" to "jam 6" without a
  part of the day mean the afternoon (working hours). A time alone means today, or tomorrow once it has passed; a
  day alone is due at 17.00. The Tenggat field, when filled, wins.
- `@word`: the room member whose first name is the word, or whose name has a word starting with it; two or more
  matches (or none) leave the word in the name and say so on a dashed chip. `#word` (`_` for spaces): the board's
  label of that name, or a new gray label created on saving.
- A dismissed chip keeps its words in the name and sets nothing; it can be brought back.

### A member's morning (phone)

```
Beranda "Perlu perhatianmu" → answer the check-in inline → reply to a mention inline
  → 👍 the announcement → open "Tugas minggu ini" → change a card's status from its header dropdown
```

### A leader's week

- **Monday**: Beranda shows **Rencana minggu ini**: each room member's open cards for the week, with members who
  have none highlighted ("Belum ada tugas minggu ini"), and a button to create one for them.
- **During the week**: Beranda shows overdue cards of the leader's rooms first.
- **Friday afternoon**: a **Tinjau minggu ini** card opens Laporan Kinerja for the week; every report row has
  **Tindak lanjuti**, which opens that card's comment box in a sheet without leaving the report.
- Built (phase 4): the rooms a leader leads are the non-HQ rooms they are in where their effective role is a leader's
  (Super User and Administrator: every non-HQ room, as they see everyone in Laporan Kinerja).
  The plan lists every other active member of those rooms with their open cards due Monday to Sunday (a card counts
  for its members, or its creator), and how many of theirs were due before the week; it shows by itself on Mondays
  and opens from Beranda on other days. "Tugas tim terlambat" (others' overdue cards in those rooms, mine excluded,
  secret ones only for who may see them) is the first line of Beranda for leaders. The review card shows from Friday
  12.00 (company time zone). Penghambat and every report row open the card with the comment box focused.

### Sensitive actions

Rahasiakan, Jadikan publik, move to another room, remove from a room, change a role, delete: a dialog that states the
effect in one sentence ("Tugas ini hanya akan terlihat oleh 3 anggotanya dan Administrator.") and names the button
after the action ("Rahasiakan tugas"), never "OK".

## Screens

Shared patterns follow `usecase/event`: the pieces in `src/ui/` (PageHeader, EmptyState, DataTable, RowActions,
ConfirmDialog, FormSheet, StatCard, BarChart); toasts for results; relative times; a destructive action under
"Zona bahaya" with confirmation. Onboarding tips appear **once per user** (stored), never on every visit.

### Beranda (`/app`)

Beranda is **"Perlu perhatianmu"**: one list of things that need this person, not a dashboard of widgets.

```
Selamat pagi, Rina
Perlu perhatianmu                                        [Tandai semua selesai]
───────────────────────────────────────────────────────────────────────────────
⚠ 2 tugas terlambat        Revisi denah · RAB renovasi                    [Buka]
❓ Pertanyaan menunggu       "Apa yang dikerjakan hari ini?" · Desain      [Jawab]
@ Budi menyebutmu           di "Pengadaan material"                        [Balas]
📢 Pengumuman belum dibaca   Libur 25 Des · HQ                       [Baca] [👍]
📅 Hari ini 11.00            Weekly meeting · ada tautan Zoom             [Buka]
✉ 3 pesan belum dibaca      Ruang Desain · 1 pesan pribadi                [Buka]
───────────────────────────────────────────────────────────────────────────────
Tugas minggu ini (5) ▸        Ruang favorit ▸        Aktivitas tim ▸
```

- Sources, in this order: overdue cards and checklist items; check-in rounds without the person's answer;
  unanswered mentions and replies to the person's comments; unread announcements addressed to them; today's events;
  cards due today; unread chats (one line per conversation); invitations to events. Each source is a query over
  existing tables (`home.ts`), not a separate feed table.
- Actions in place: **Jawab** and **Balas** open an inline editor under the line; **👍** cheers without opening;
  the rest open the item. A line disappears when it no longer applies (answered, read, done) after the next
  socket event. **Tandai semua selesai** marks notifications and announcements read; it never changes tasks.
- Leaders (owner, admin, manager) also see **Rencana minggu ini** on Mondays and **Tinjau minggu ini** on Fridays
  (see "A leader's week").
- When nothing needs the person: "Semua beres 🎉" and the next three due cards.
- First run for the owner: the setup checklist from "Owner setup" above the list.

### Ruang (`/app/ruang`)

Tabs **Semua / HQ / Tim / Proyek / Arsip**, search, sort (A–Z, Z–A, terbaru dibuat, terlama dibuat, terakhir
diperbarui), favorite star (per user). Each room card: name, kind, description, member avatars, open tasks count,
unread chat dot. **Buat ruang** dialog: name, kind (Tim / Proyek), description, members to add, template (Kosong,
Antrean–Dikerjakan–Selesai–Batal, Alur persetujuan, Alur proyek klien; see "Board templates"); after creating, the room
opens.

### Room workspace (`/app/ruang/:roomId/...`)

Header: room name with a favorite star, kind badge, member avatars with **Tambah anggota**, **Akses** (my effective
role and what it allows), **Pengaturan** (for those who may). Below it, **tabs for every enabled feature** (scrollable
on phones), rendered by a shared `RoomWorkspace` component; disabled features have no tab. Each room has a **default
tab** (room setting: Ringkasan, Tugas, Chat Grup, or Pengumuman; templates set Tugas for divisions and projects,
Pengumuman for HQ), opened when the room is entered from the sidebar. Unread chat and unread announcements show a dot
on their tab.

| Page | Path |
|---|---|
| Ringkasan | `/app/ruang/:roomId` |
| Tugas | `/app/ruang/:roomId/tugas?view=kanban\|list\|kalender\|tabel` |
| Chat Grup | `/app/ruang/:roomId/chat` |
| Pengumuman | `/app/ruang/:roomId/pengumuman`, `/app/ruang/:roomId/pengumuman/:postId` |
| Jadwal | `/app/ruang/:roomId/jadwal`, `/app/ruang/:roomId/jadwal/:eventId` |
| Pertanyaan | `/app/ruang/:roomId/pertanyaan`, `/app/ruang/:roomId/pertanyaan/:checkinId` |
| Dokumen & File | `/app/ruang/:roomId/dokumen`, `/app/ruang/:roomId/dokumen/:itemId` |
| Pengaturan ruang | `/app/ruang/:roomId/pengaturan` |

**Ringkasan**: one tile per enabled feature with its latest items (four newest cards with list and due date, the last
chat message, the latest announcement, the next event, the open check-in, the newest documents).

### Tugas

```
 Filter (2) | Kanban ▾ | Arsip tugas | Arsip list                       [+ List]
 +----------------+ +----------------+ +----------------+ +----------------+
 | Antrean      3 | | Dikerjakan   2 | | ✓ Selesai    5 | | ⊘ Batal      0 |
 |----------------| |----------------| |----------------| |----------------|
 | [Revisi] Denah | | RAB renovasi   | | Brief klien    | |                |
 |  📅 20 Nov  👤2 | |  📅 Terlambat  | |                | |                |
 |  ☑ 1/3  💬 4    | |                | |                | |                |
 | + Buat tugas   | | + Buat tugas   | | + Buat tugas   | | + Buat tugas   |
 +----------------+ +----------------+ +----------------+ +----------------+
```

- **Views**: Kanban (drag cards between lists and within a list; drag lists), List (grouped by list), Kalender
  (month and week by due date; drag to change the date), Tabel (one row per card, sortable). The view is in the URL.
- **Filter dialog**: name, labels, members, due (Semua, Terlambat, Hari ini, Segera, rentang tanggal), "Filter (n)",
  Reset / Terapkan.
- **List**: name, type (`complete_type`: `todo` | `done` | `blocked`; UI "Biasa", "Selesai", "Batal"), WIP limits are
  out of scope. A list's menu: rename, change type (with a note that reports count cards in `done` lists as
  finished), move, archive (all its cards, or only the cards: Cicle's "archive cards in a list").
- **Quick create**: "+ Buat tugas" in a list, type the name, Enter to add another, Escape to stop.
- **Card sheet**: a sheet beside the board on wide screens (the board stays visible and clickable; another card
  replaces the sheet's content; ↑/↓ moves between cards of the list; the URL holds `?kartu=<id>`), full screen on
  phones. The header's status dropdown ("Dikerjakan ▾") moves the card to another list of the board, so no action
  needs drag and drop.

```
+----------------------------------------------------------+-------------------+
| [cover image]                                            | KELOLA            |
| Revisi denah lantai 2                     [Dikerjakan ▾] |  Anggota          |
| di Dikerjakan · Ruang Desain · dibuat Rina, 2 hari lalu  |  Label            |
| Label: [Revisi] [Renovasi]   Tenggat: 20 Nov 17.00       |  Tanggal          |
| Anggota: (R)(B)   Akses: 2 orang                         |  Ulangi           |
| Catatan   [rich text …]                                  |  Ceklis           |
| Ceklis "Gambar kerja"  ███░░ 1/3                          |  Lampiran / Cover |
|   ☑ Denah  ☐ Tampak (Budi, 19 Nov)  ☐ Potongan           | AKSI              |
| Lampiran  denah-v2.pdf · foto-lokasi.jpg   [Unggah]      |  Pindahkan        |
| Komentar & Aktivitas   [Tampilkan aktivitas]             |  Salin            |
|   Budi: "Sudah saya revisi" · 👍 Oke (2) · Dibaca 3      |  Rahasiakan…      |
|   [Tulis komentar… @sebut]  [🎙]                          |  Arsipkan         |
+----------------------------------------------------------+-------------------+
```

  - Fields: name, list (status select), description (rich text), labels, members (assignees), start and due date and
    time, workload ("Bobot kerja": a number in jam, hari, or poin; optional), cover (an attached image), checklists
    with items (each item: name, done, members, start and due date, attachments; reorder and move between the card's
    checklists; copy a checklist or an item), attachments (upload, drag and drop, paste an image; rename), comments
    with one level of replies, mentions, cheers on the card, comments, replies, and attachments, voice notes, and
    "Dilihat oleh" (who has opened the card).
  - Reminders to card members one day and one hour before the start and the due time (and the same for checklist
    items with dates), each sent once.
  - **Ulangi** (recurring card): target list; frequency daily / weekly (days of week) / monthly (day of month);
    name suffix (none, date, week number, sequence number); start and end date; creation time; what to copy
    (labels, members, checklists, checklist items, item members, attachments). The generated card's due date follows
    the frequency (daily: next day; weekly: 7 days; monthly: same day next month). See "Scheduler".
  - **Pindahkan**: to another list in the room, or to another room's list (position: top or bottom). Comments,
    attachments, checklists, labels that exist in the target room, and members who belong to it are kept; the sheet
    lists what is dropped before it moves.
  - **Salin**: name, what to keep (labels, members, checklists, item members, item due dates, attachments), target
    room and list.
  - **Arsipkan / Pulihkan**; archived cards and lists are found under "Arsip tugas" and "Arsip list" with search.
- Card labels belong to the board (name and one of eight palette colors); the label picker creates new ones inline.
  Moving a card to another room keeps a label only when the target board has one with the same name.

### Board templates

Chosen when a room is created; lists can be changed afterwards. Kinds in brackets.

| Template | Lists |
|---|---|
| Kosong | none |
| Kerja harian (default) | Antrean, Dikerjakan, Selesai [done], Batal [blocked] |
| Alur persetujuan (cuti, anggaran, request konten) | Pengajuan, Review atasan, Review HR/Finance, Disetujui [done], Ditolak [blocked] |
| Alur proyek klien | Antrean, Desain & konsep, Anggaran & approval, Pengadaan, Pelaksanaan lapangan, Verifikasi & serah terima, Selesai [done] |
| Program donor | Antrean, Desain program, Anggaran & approval donor, Pengadaan logistik, Implementasi lapangan, Laporan & pertanggungjawaban, Selesai [done] |

### Chat Grup and Pesan pribadi

```
+--------------------------------------------------------+---------------------+
| Chat Grup · Ruang Desain              [Cari] [Media]   | Anggota (6)         |
|                                                        |  ● Rina  ● Budi     |
|            ─── Hari ini ───                            | Media & dokumen     |
| Budi  09.12  Makan siang bareng?                       |  [img] [img] [pdf]  |
|                       Rina 09.14  Ayo 🙌  ✓✓ Dibaca 4  |                     |
| [📎] [Tulis pesan…                         ] [🎙] [Kirim]|                     |
+--------------------------------------------------------+---------------------+
```

- Messages: text (plain with links and mentions), images and files (R2), voice notes, replies to a message, edit and
  delete own message (shown as "Pesan dihapus"), cheers. Newest at the bottom; older messages load on scroll.
- Message menu (hover on desktop, long-press on phones): Balas, Cheers, Salin, **Jadikan tugas**, **Jadikan
  pengumuman**, Ubah and Hapus (own messages). See "Chat → task or announcement".
- Read state per user per conversation (`last_read_message_id`), shown as "Dibaca N" on the last own message and the
  list of readers on tap. Unread counts on rooms and on Pesan.
- **Pesan pribadi** (`/app/pesan`): a list of conversations on the left, the conversation on the right; "Pesan baru"
  picks a colleague. Direct messages are visible only to the two people, never to `owner`/`admin` (stated in
  Pengaturan > Privasi).
- Text size control (Kecil, Normal, Besar), per user.

### Pengumuman

- List: title, author, date, recipients count, comment count, status (Aktif / Selesai), "Selesai otomatis" date.
- Create: title, body (rich text with images and files), when it closes (Tidak pernah / Selesai otomatis after N days
  / a date), recipients (all room members by default, "Pilih semua"), secret switch. Recipients get a notification.
- Detail: body, attachments, comments with replies, cheers, "Diterima oleh N anggota" with who has read it.
- Use as a **discussion thread**: a closing date doubles as the target date of an issue ("Isu vendor A, selesaikan
  sebelum 28 Nov").

### Jadwal

- Calendar of the room (month, week, agenda); **Jadwal Saya** shows events across rooms.
- Event: title, start and end (or all day), repeat (none, daily, weekly on days, monthly, until a date or count),
  participants, secret switch, notes (rich text, a meeting link). Comments and cheers on each occurrence ("rekap
  hasil meeting").
- Reminders to participants: at the start, and N minutes before (setting per event: none, 10, 30, 60 minutes,
  1 day).
- **Langganan kalender**: a private ICS feed per user (`/cal/<token>.ics`, public route with an unguessable token,
  rotatable) for Google or Apple Calendar. Two-way sync is out of scope.

### Pertanyaan (check-ins)

- Create: question, days of the week, time, recipients, secret switch. Examples in the empty state: "Apa yang kamu
  kerjakan hari ini?", "Berapa penjualan minggu ini?".
- At each scheduled time, each recipient gets a notification and an open **round**. The check-in page lists rounds by
  date; each round shows the answers (rich text with attachments), who has not answered yet, comments, and cheers on
  each answer.
- Pause / resume (resuming starts from the next time; rounds missed while paused are not opened); archive.
- The round's notification is its reminder; a new round marks the previous round's notification read.

### Dokumen & File

- A tree of folders; in a folder: documents (rich text, written in the app), uploaded files, and subfolders. Search,
  filter by type, sort, archive.
- Document: title, body, secret switch, comments, cheers, version history (each save keeps the previous body for 30
  days, at most 20 versions).
- File: name, type, size, preview for images and PDF (in the browser), download.
- **Tambah berkas** menu: Buat dokumen, Buat folder, Unggah file.

### Tugas Saya (`/app/tugas-saya`)

Cards the user is a member of, across rooms, as List or Kalender: groups Terlambat, Hari ini, Minggu ini, Nanti,
Tanpa tenggat; filters by room and label. Checklist items assigned to the user appear as their own rows.

### Laporan Kinerja (`/app/laporan`)

```
 Periode [Minggu lalu ▾]  Grafik [Harian ▾]  Anggota [Budi ▾]  Ruang [Semua ▾]
 +---------------------------------------------------------------------------+
 | Budi Santoso · Anggota                         Penilaian: Cukup           |
 | Semua 12 | Belum 2 (17%) | Dikerjakan 3 | Terlambat 2 | Selesai 5 (42%)    |
 | Saran: Penyelesaian cukup, tetapi 2 tugas lewat tenggat lebih dari 3 hari.|
 | Penghambat: "RAB renovasi" belum dikerjakan 9 hari; "Denah" dikerjakan    |
 |             12 hari.                                                      |
 | [grafik selesai vs terlambat per hari]                                    |
 | Rangkuman: tab Semua / Terlambat / Dikerjakan / Belum / Selesai (tabel)  |
 +---------------------------------------------------------------------------+
```

- **Which cards**: a card counts for each of its members; a card with no member counts for its creator. Archived
  cards do not count; cards in archived rooms and archived lists do (history). Only cards the viewer may open count
  (the visibility rules), so a Manager's report of someone covers the rooms the Manager is in. Cards created after the
  cut-off (below), and cards finished before its start, are left out.
- **Status** of a card in a period `[start, end)` (days in the company's time zone, weeks from Monday), judged at the
  cut-off: the period's end, or now for a period not over. A card finished after the cut-off counts as not finished.
  - **Selesai**: `complete_type = 'done'`, with `complete_set_at` within `[start, cut-off)`. **Selesai terlambat** (shown,
    not scored separately): finished after its due date.
  - **Terlambat**: not finished, due before the cut-off.
  - **Dikerjakan**: not finished, due at or after the cut-off.
  - **Belum**: not finished, no due date.
  - **Batal**: `complete_type = 'blocked'` (Batal, Ditolak): listed, not scored, not in the total.
- **Penilaian** (our own formula, in `reports.ts`, unit-tested): with S, T, D, B the counts above and N = S + T + D + B,
  `score = (3S + D − 2T) / max(1, N)`; **Bagus** ≥ 1.5, **Cukup** ≥ 0.5, **Kurang** otherwise; **Belum cukup data**
  when N < 3.
- **Saran**: one sentence from the counts: how much was finished (S/N ≥ 50 % "baik", ≥ 25 % "cukup", else "masih
  sedikit"), then the late cards (how many are more than 3 days late at the cut-off), or else many cards without
  a due date (B > N/2), or else "tidak ada yang terlambat".
- **Penghambat**: the oldest open card never moved from the list it was created in ("belum dikerjakan N hari", since
  it was created) and the oldest open card moved at least once ("dikerjakan N hari", since its first move), each when
  it is at least 7 days old at the cut-off.
- **Grafik** per day or per week of the period: cards finished in it, and cards that became late in it (their due date
  falls in it and they were not finished by then).
- Who may see whose report: everyone their own ("Rapor saya"); Manager (company role) the people in their rooms
  other than HQ;
  Super User and Administrator everyone. The team view has one row per active person the viewer may see.

### Aktivitas (`/app/aktivitas`)

A feed of what happened: "Budi memindahkan *Denah* dari Dikerjakan ke Selesai", "Rina mengomentari…", "Sari bergabung
ke Ruang Finance". Filters: feature, room, person, period. Each line links to its item. Kept for 365 days (setting).

- For leaders (Super User, Administrator, Manager), like the sidebar group it sits in. A line shows when the viewer
  sees its room and may open its item (the same check as opening it: secret cards, posts, docs, events, check-ins);
  Pengelolaan sees every room's lines. Lines of a checklist that was deleted show only to Pengelolaan (its card is
  unknown). Files of direct chats never appear.
- Newest first by time, grouped by day; 50 lines a page ("Muat lebih banyak"). Features: Tugas (cards, lists,
  labels, checklists, templates), Komentar, Pengumuman, Dokumen & File, Jadwal, Pertanyaan, Ruang & anggota.
- The sentence comes from the action and the names its row kept (`contract-activity.ts`), so it reads well after
  renames and deletions. A card opens in the sheet beside the feed.
- Setting `ruangtim.activityDays` (default 365, 30–3650); the daily `retention_sweep` deletes older lines.

### Notifications

Bell menu with tabs **Semua / Belum dibaca**, "Tandai semua dibaca", and a page `/app/notifikasi`. A notification
when someone: assigns you to a card or checklist item; mentions you; comments or cheers on your item or on an item you
are a member of; replies to your comment; sends you a direct message; posts an announcement to you; invites you to an
event; a check-in round opens for you; a card or checklist item you are on starts or is due in one day or one hour,
or becomes overdue; adds you to a room.
Per-user preferences (Pengaturan akun > Notifikasi) turn each kind on or off, and set quiet hours for Web Push
(phase 5).

### Search (top bar)

One box for rooms, cards, checklist items, comments, posts, events, check-ins and their answers, documents, chat
messages, and files (by name); the best hits as you type (↑/↓, Enter), "Semua hasil" opens `/app/cari` with filters by
kind and room. Every word is a prefix ("gran" finds "granit"), accents are ignored ("cafe" finds "Café"), titles rank
above bodies. Respects visibility: a hit is shown only when its scope check (the same as opening it) passes, so secret
items, rooms one is not in, and other people's direct messages never appear (Pengelolaan included for direct
messages). People are found on Anggota, not here.

### Anggota (`/admin/anggota`) and invitations

- People: name, email, company role, rooms, status (Aktif, Diundang, Nonaktif), last active. Actions: change role,
  reset password (temporary password, as the starter does), deactivate, remove (confirm; their content stays,
  attributed to "Mantan anggota").
- **Undang**: up to 15 emails (one per line), company role, rooms to join. Each invitation gets a link
  `/gabung/<token>` valid for 7 days (setting), copy and WhatsApp buttons per person, revoke, resend (new token).
- `/gabung/<token>` (public page): shows the company and who invited; the person sets their name and password (or
  signs in, when the email already has an account) and lands on Beranda. Expired or revoked links say so and suggest
  asking the inviter.
- Managers invite from a room's **Tambah anggota** (role `member` or `contributor`, into that room).
- An open admin session is not enough to open an admin account (the starter's setting `auth.confirmAdminChanges`, on by
  default): the acting admin types their own password to make somebody Administrator, reset an Administrator's
  password, create or resend an invitation as Administrator, or hand Super User to somebody who is not an
  Administrator yet. Nothing else asks. Wrong passwords count per session together with the starter's.
- Resending follows the same role limits as inviting: somebody demoted to Manager can revoke, not resend, the
  Administrator invitations they sent before.

### Pengaturan (`/admin/settings`, plugin sections)

- Perusahaan: name, logo (R2), time zone, working days and hours (used by reminders).
- Fitur bawaan ruang baru: which features a new room has.
- Berkas: maximum upload size.
- Retensi: activity log days, document version days.
- Privasi: a note that direct messages are private.
- Undangan: link validity days.
- Phase 5: Email (on/off, sender), Web Push keys (generated), API (on/off).

## Domain

All tables are created by the plugin's migrations (`ruangtim_0001_…`), `after: ['auth', 'settings']`, prefixed `rt_`
so they never collide with starter tables. Timestamps are UTC milliseconds (`INTEGER`). Foreign keys to `users(id)` use
`ON DELETE SET NULL` for authored content (kept after a person is removed) and `ON DELETE CASCADE` for membership and
personal state.

### Alignment with Cicle's data model

The tables follow the entities and fields of Cicle's published API schemas (api-docs.cicle.app, "Schemas": Company,
Team, List, Card, Label, Checklist, Checklist Item, Attachment, Comment, Discussion, Cheer; read 18 November 2026),
translated from their document model (MongoDB-style `_id`, embedded arrays) into relational SQLite: embedded arrays
become join tables, `{ status }` objects become columns. Only the data model is followed; the API itself is not
copied (see phase 5). What this means in practice:

| Cicle entity and fields | Here |
|---|---|
| Company: `name`, `desc`, `logo`, `creator`, role arrays `admins`, `managers`, `spvs`, `members` (`fullName`, `photoUrl`, `status`, `bio`), `archived` | One company per Worker: name, description, logo are settings; roles are `rt_members.role`. Cicle's API calls the fourth role **SPV** ("requires SPV or above"); the tutorials call it Kontributor. Code uses `contributor`, the UI says "Kontributor". |
| Team: `name`, `desc`, `creator`, `type`, `members`, `boards[]`, one `bucket`, `groupChat`, `blast`, `checkIn`, `schedule` each, `archived` | `rt_rooms` (`kind` = type) with `rt_room_members`; one board, chat, announcement area, check-in area, schedule, and document root per room. A room may have several boards later (`rt_boards`). |
| Board: `name`, `desc`, `lists[]`, `labels[]` | `rt_boards`; labels belong to the **board**, not the room. |
| List: `name`, `board`, `complete { status, type, setAt }` | `rt_lists.complete_type` (`todo` \| `done` \| `blocked`) and `complete_set_at`. |
| Card: `name`, `desc`, `cover`, `creator`, `members`, `labels`, `checklists`, `allChecklistItemsCount`, `attachments`, `comments`, `cheers`, `complete { status, type, setAt }`, `isNotified { startOneHour, startOneDay, dueOneHour, dueOneDay }`, `archived`, `isPublic`, `workload { value, measurement }`, `seen[]`, `startDate`, `dueDate` | `rt_cards` with the same fields: `complete_type` copied from the list when the card enters it, `reminders_sent` flags, `secret` (= not `isPublic`), `workload_value` and `workload_unit`, read state in `rt_seen`, checklist counts cached on the card. |
| Checklist: `name`, `checklistItems`, `checklistItemsCount`, `creator` | `rt_checklists` with cached counts. |
| Checklist Item: `name`, `complete`, `members[]`, `attachments[]`, start and due dates, `isNotified` | `rt_checklist_items` + `rt_checklist_item_members`; attachments through `rt_files`. |
| Attachment: `name` (renamable), `url`, `type`, `mimeType`, `creator`, `isDeleted`, `seen[]`, `cheers[]` | `rt_files` (soft delete, rename), seen and cheers through the shared tables. |
| Comment: `content`, `creator`, `discussions[]`, `cheers[]`, `seen[]`, `featureType`, mentioned users | `rt_comments` (top level) with **one level of replies** (Cicle's "discussions"), `target_type` = featureType. |
| Cheer: `content` (an emoji or short text), `creator`, `receiver`, `primaryParent { id, type }`, `secondaryParent { id, type }`, `featureType` | `rt_cheers` with the same parent pair and `receiver_id` (who is notified). |

### People and access

- `users.email` (`TEXT COLLATE NOCASE`, unique): added to the starter's table by the plugin's first migration, as
  `login: 'email'` requires (docs/plugins/SPEC.md); the starter's `users` row keeps the password and session state.
- `rt_members(user_id PK → users, full_name, photo_file_id, bio, status, role CHECK(owner|admin|manager|contributor|
  member), joined_at, last_active_at)`. Exactly one `owner` (partial unique index). `status` is a short line the
  person sets ("Cuti sampai Senin").
- `rt_invitations(id, token_hash UNIQUE, email, role, room_ids JSON, invited_by, created_at, expires_at,
  accepted_at, revoked_at)`.
- `rt_item_access(item_type CHECK(card|post|event|checkin|doc), item_id, user_id, role CHECK(manager|contributor|member),
  set_by, set_at, PK(item_type, item_id, user_id))` (migration `ruangtim_0006_item_access`).
- `rt_user_prefs(user_id PK, prefs JSON)`: favorite rooms, recently opened rooms (last 5), last Quick create room
  and list, text size, tips seen, dismissed setup checklist, notification settings.

### Rooms

- `rt_rooms(id, kind CHECK(hq|team|project), name, description, color, features JSON, default_tab
  CHECK(summary|tasks|chat|posts), created_by, created_at, updated_at, archived_at, sort)`; the single `hq` room is inserted by the first migration (partial unique index on `kind='hq'`)
  and renamed with the company name at setup.
- `rt_room_members(room_id, user_id, role NULL, added_at, PK(room_id, user_id))`. Every member is in `hq`.

### Tasks

- `rt_boards(id, room_id, name, description, created_by, created_at, updated_at, archived_at)`: one per room, created
  with the room (more boards per room are out of scope for now, but nothing assumes one).
- `rt_lists(id, board_id, name, complete_type CHECK(todo|done|blocked), complete_set_at, position REAL, created_at,
  updated_at, archived_at)`. UI: "Biasa" (`todo`), "Selesai" (`done`), "Batal" (`blocked`).
- `rt_cards(id, room_id, board_id, list_id, name, description JSON, description_text, cover_file_id, start_at,
  due_at, position REAL, complete_type CHECK(todo|done|blocked), complete_set_at, secret, workload_value REAL NULL,
  workload_unit CHECK(hour|day|point) NULL, reminders_sent INTEGER (bit flags: start 1 day, start 1 hour, due 1 day,
  due 1 hour, overdue), checklist_items_total, checklist_items_completed, created_by, created_at, updated_at, moved_at,
  archived_at, recurrence_id, source_message_id NULL)`. `source_message_id` links a card made with "Jadikan tugas"
  (also on `rt_posts`). `complete_type` and `complete_set_at` copy the list's type when the card enters a
  list; reports read them. The checklist counts are kept in step by every checklist write (no `COUNT` on boards).
  Changing a date clears the matching `reminders_sent` flags.
- `rt_card_members(card_id, user_id, added_by, added_at)`.
- `rt_labels(id, board_id, name, color CHECK(one of the palette keys), created_by, created_at)`,
  `rt_card_labels(card_id, label_id)`.
- `rt_checklists(id, card_id, name, position, items_total, items_completed, created_by, created_at, updated_at)`.
- `rt_checklist_items(id, checklist_id, card_id, name, completed, completed_at, completed_by, start_at, due_at,
  reminders_sent, position, created_by, created_at, updated_at)`, `rt_checklist_item_members(item_id, user_id)`.
  An item can move to another checklist of the same card (Cicle's reorder allows it).
- `rt_recurrences(id, card_id UNIQUE, list_id, rule JSON, next_run_at, last_run_at, sequence, active, created_by,
  created_at, updated_at)`: rule = frequency, days, day of month, name suffix, start, end, time, copy options. The
  copies are created by `created_by` (who set the rule) and carry `rt_cards.recurrence_id`.
- `rt_card_moves(card_id, from_list_id, to_list_id, by, at)`: the history the reports read.
- Positions are fractional (`REAL`), rebalanced inside one write when two neighbours get closer than 1e-6.

### Communication

- `rt_conversations(id, kind CHECK(room|direct), room_id NULL, user_a, user_b, last_message_at)`: one per room with
  chat enabled, one per pair for direct chats (`user_a < user_b`, unique).
- `rt_messages(id, conversation_id, author_id, body_text, reply_to_id, file_id, kind CHECK(text|file|voice|system),
  created_at, edited_at, deleted_at)`, index `(conversation_id, id)`.
- `rt_reads(conversation_id, user_id, last_read_message_id, PK)`.
- `rt_posts(id, room_id, title, body JSON, body_text, closes_at, closed_at, secret, source_message_id NULL,
  created_by, created_at, archived_at)`, `rt_post_recipients(post_id, user_id, read_at)`.
- `rt_events(id, room_id, title, starts_at, ends_at, all_day, repeat JSON, reminder_minutes, reminded_until, notes
  JSON, notes_text, location, secret, created_by, created_at, updated_at, archived_at)`, `rt_event_participants(event_id,
  user_id)`, `rt_event_exceptions(event_id, occurrence_at, cancelled)`. Occurrences are computed (pure
  `recurrence.ts`), not stored, except comments, which point at `(event_id, occurrence_at)` (null for an event that
  does not repeat, so its comments survive a change of time). An all-day event ends at the midnight after its last day.
  `reminded_until`: reminders due up to then were sent (an edit moves it to now, so nothing is sent twice).
- `rt_checkins(id, room_id, question, days JSON, time, secret, paused, next_round_at, created_by, created_at,
  updated_at, archived_at)`, `rt_checkin_recipients(checkin_id, user_id)`, `rt_checkin_rounds(id, checkin_id, opens_at,
  UNIQUE(checkin_id, opens_at))`, `rt_checkin_answers(id, round_id, checkin_id, user_id, body JSON, body_text,
  created_at, edited_at, UNIQUE(round_id, user_id))`.
- `rt_calendar_feeds(user_id PK, token_hash UNIQUE, created_at)`: the private ICS feed; a new token replaces the old.

### Documents and files

- `rt_folders(id, room_id, parent_id, name, archived_at)`.
- `rt_docs(id, room_id, folder_id, title, body JSON, body_text, secret, created_by, updated_by, created_at,
  updated_at, archived_at)`, `rt_doc_versions(doc_id, body JSON, saved_by, saved_at)`.
- `rt_files(id, room_id NULL, key UNIQUE, name, kind CHECK(image|video|audio|pdf|document|archive|other),
  mime_type, size, target_type NULL, target_id NULL, folder_id NULL, created_by, created_at, updated_at, deleted_at)`:
  one row per R2 object. `target_type`/`target_id` say what it is attached to (`card`, `checklist_item`, `comment`,
  `message`, `post`, `event`, `checkin_answer`, `doc`), `folder_id` places a standalone file in Dokumen & File;
  avatars and the logo have neither. `name` can be renamed; the R2 key never changes. Deleting sets `deleted_at` (the
  attachment disappears at once); the scheduler removes the object after 7 days.

### Shared

- `rt_comments(id, room_id, target_type CHECK(card|post|event|checkin_answer|doc|file), target_id, occurrence_at
  NULL, parent_id NULL, content JSON, content_text, created_by, created_at, updated_at, deleted_at)`, index
  `(target_type, target_id, id)`. A row with `parent_id` is a reply (Cicle's "discussion"); replies have no replies.
  Deleting a comment deletes its replies, their cheers, and its attachments (as Cicle does). Only the author edits.
- `rt_mentions(source_type CHECK(comment|message|post|doc|checkin_answer), source_id, user_id)`: written with the
  source, read by notifications.
- `rt_cheers(id, room_id NULL, content, created_by, receiver_id, primary_type, primary_id, secondary_type NULL,
  secondary_id NULL, created_at)`, unique `(primary_type, primary_id, created_by, content)`. `primary_*` is what was
  cheered (`card`, `comment`, `file`, `message`, `post`, `doc`, `checkin_answer`); `secondary_*` is the thing it
  sits in (the card of a comment), so a notification opens the right page. `receiver_id` is the author of the
  cheered item. `content` is an emoji or a short text (≤ 16 characters).
- `rt_seen(target_type CHECK(card|comment|file|post|doc), target_id, user_id, seen_at, PK)`: "read by" outside chat
  (chat uses `rt_reads`). Written at most once per user and item, when the item is opened.
- `rt_notifications(id, user_id, kind, actor_id, target_type, target_id, room_id, summary, created_at, read_at)`,
  index `(user_id, read_at, id)`; kept 90 days.
- `rt_activity(id, room_id, actor_id, action, target_type, target_id, summary JSON, created_at)`; written in the same
  transaction as the change it describes; kept per the retention setting.
- `rt_jobs(id, kind, ref_id, run_at, attempts, last_error, PK id)`, index `run_at` (see "Scheduler").
- `rt_search(title, body, kind UNINDEXED, item_id UNINDEXED, room_id UNINDEXED)`: FTS5 (`unicode61 remove_diacritics
  2`), rowid `item_id × 16 + kind code` (search-schema.ts). Kept by SQL triggers on every source table (insert, update
  of the indexed columns, delete; soft-deleted comments, messages, and files leave it), filled from existing rows by
  its migration. Backups dump its rows with their rowid and skip FTS5's shadow tables (a `main` change made for this).
- Phase 5: `rt_api_keys(id, kind CHECK(company|user), prefix, hash, name, user_id, room_id, scopes JSON, created_by,
  created_at, expires_at, last_used_at, revoked_at)`, `rt_push_subscriptions(id, user_id, endpoint UNIQUE, p256dh,
  auth, created_at)`, `rt_outbox(id, channel CHECK(email|push), payload JSON, attempts, next_at)`.

Short-lived tables in `rowlessTables`: `rt_jobs`, `rt_outbox`, `rt_api_rate` (phase 5).

## Realtime

- `GET /api/ruangtim/live` (WebSocket upgrade with the session cookie) is forwarded to `Db.fetch`; the plugin's
  `fetch` hook accepts it with tags `['ruangtim', 'u:<userId>']` and stores the session hash in the attachment, like
  `catatbareng/realtime.ts`. `init` sets the WebSocket auto-response to pings.
- After each write method, `afterWrite` turns the method's result into events and sends each socket only the events
  it may see: `{ t: 'room', roomId, what: 'cards'|'chat'|'posts'|'events'|'checkins'|'docs'|'members' }`,
  `{ t: 'conversation', id }`, `{ t: 'notifications', unread }`, `{ t: 'presence', userId, online }`. Events never
  carry item contents; the page refetches through the API (TanStack Query invalidation), which applies access rules.
- Typing indicators are out of scope (they would need writes from the socket handler).
- A closed socket reconnects with backoff; the page refetches what it shows after a reconnect.
- Presence: online while a socket is open (computed from `state.getWebSockets()`), `last_active_at` updated at most
  once per 5 minutes by API calls.

## Scheduler

- `rt_jobs` holds the next run of each recurring thing: `card_recurrence`, `checkin_round`, `event_reminder`,
  `post_close`, `due_reminder`, `file_purge`, `retention_sweep`, phase 5 `outbox_flush`.
- Every write method that creates, changes, or removes such a thing upserts its job in the same transaction, then
  `scheduleAlarm()` points the alarm at the earliest `run_at` (pattern of `gb` in `usecase/qris-bridge`).
- The `alarm` hook takes due jobs in batches of 50 and handles each in its own `ctx.write(...)` step; a job computes
  and stores its next `run_at` in that same step. Failures retry with backoff (1, 5, 30 minutes), then record
  `last_error` and skip to the next scheduled run.
- Network calls (email, push) happen only in phase 5, outside the lock, between steps.
- Missed runs (the object was idle) are caught up once, not repeated: a daily recurring card that missed three days
  creates one card for today.

## Server shape

- One plugin `ruangtim`, RPC methods prefixed `ruangtim` (`ruangtimCreateCard`). Server code split by topic:
  `access.ts`, `members.ts`, `invitations.ts`, `rooms.ts`, `boards.ts`, `cards.ts`, `checklists.ts`, `recurrence.ts`,
  `chat.ts`, `posts.ts`, `events.ts`, `checkins.ts`, `docs.ts`, `files.ts`, `comments.ts`, `cheers.ts`,
  `notifications.ts`, `activity.ts`, `home.ts` (Beranda sources), `search.ts`, `reports.ts`, `jobs.ts`,
  `realtime.ts`, phase 5 `api.ts`, `email.ts`, `push.ts`.
- Pure modules with unit tests: `access.ts` (`effectiveRole`, `can`), `recurrence.ts` (cards, events, check-ins),
  `positions.ts`, `richtext.ts` (TipTap JSON validation and plain text), `reports.ts` (classification and score),
  `ics.ts`, `quickparse.ts`.
- Every method that reads or writes an item takes `userId` and checks access in the same synchronous block as the
  write (README: no `await` between the check and the write).
- Routes under `routes/api/ruangtim/` (members' work), `routes/api/admin/ruangtim/` (company administration),
  `routes/public/gabung/[token].tsx` and `routes/public/cal/[token].tsx` (public), `routes/api/ruangtim/files/` with
  `upload = { maxSize }`.
- Lists with many rows use `ListSpec` and `listPage()` (members, archived cards, activity, files).
- R2 keys: `rooms/<roomId>/<fileId>/<safe name>`, `users/<userId>/avatar`, `company/logo`. `userDeleted` removes a
  removed person's avatar; their uploads stay with the room.
- Sizes and limits in `contract.ts`: card and item names 200, comment 10 000 characters, message 4 000, checklist 100 items, labels
  30 per room, room name 80, members of a room unlimited, recipients unlimited.

## Starter changes

None needed for phases 1–4: everything uses existing plugin hooks, `src/project/` files, and shared files
(`wrangler.jsonc` for the R2 bucket, `.dev.vars.example` for phase-5 secrets). If a phase finds a missing filter or
slot, it is added on `main` first (AGENTS.md).

Project files: `src/project/config.ts` (`appName`, `areas: 'combined'`, `disabled: ['home', 'notes']`,
`login: 'email'`, `passwordMinLength: 8`, `roleLabels: { admin: 'Pengelola', member: 'Anggota' }`, `replace` of the
users page and routes), `settings.overrides.ts` (hide public signup, site title), `testing.ts` (accounts through
`rt_members`), `head.tsx` + `theme.css`, `env.d.ts` (`FILES`, phase-5 secrets), `installer.json`.

## Phases

Each phase ends with typecheck, tests, a manual pass in `bun run dev` on a phone width and a desktop width, and an
update of `docs/ruangtim/PLAN.md` and `HANDOFF.md`.

### Phase 0: project and accounts

- `bun run init-project ruangtim --app-name "Ruang Tim"`, `src/project/*`, R2 binding, `AGENTS.project.md`.
- `rt_members`, `rt_rooms` (HQ), `rt_room_members`, `rt_invitations`, `rt_user_prefs`; derived starter role.
- `/setup` creates the owner and the HQ room; company name and time zone settings.
- The `/app` layout (sidebar with favorite and recent rooms, phone bottom navigation, top bar) as an empty shell.
- Anggota page, invitations with links (per person "Kirim lewat WhatsApp", "Salin pesan grup"), `/gabung/<token>`
  with the welcome card, role changes, deactivate and remove, password reset.
- Tips-seen and undo-toast helpers used by every later phase.
- `access.ts` with the full matrix and its unit tests (used from phase 1 on).
- **Done when**: an owner invites two people by link, they join, each sees only what their role allows on Anggota,
  and the shared starter tests pass with `testing.ts`.

### Phase 1: rooms and tasks

- Rooms: list, create (templates), settings (features, default tab, rename, archive, restore), members with room
  roles, Akses panel, favorites and recent rooms in the sidebar, feature tabs.
- Owner setup's template step ("Tim kamu kerja seperti apa?") and the setup checklist.
- Board: lists (kinds, order, archive), cards (quick create, sheet, members, labels, dates, description, checklists
  and items, attachments, cover, comments with replies and mentions, cheers, move within and across rooms, copy,
  secret with confirmation, archive and restore).
- Views: Kanban with drag and drop (dnd-kit), List, Tabel, Kalender; filter dialog; archive pages.
- Files: upload routes, R2, download with access check, image preview.
- Card sheet beside the board, status dropdown, undo toasts for archive and moves within a room, confirmation
  dialogs for sensitive actions.
- Quick create dialog with explicit fields (tasks only in this phase).
- Tugas Saya; Beranda "Perlu perhatianmu" with the task sources (overdue, due today); activity rows for every write
  of this phase.
- **Done when**: the two official case studies (an architecture firm's client project moving through Desain → RAB →
  Pengadaan → Lapangan → Serah terima, and an NGO's donor programme) can be run end to end by three accounts with
  different roles, and every forbidden action answers 404 or 403 in tests.

### Phase 2: communication and realtime

- WebSocket channel, `afterWrite` events, reconnect, presence.
- Chat Grup and Pesan pribadi (text, replies, files, voice notes, edit, delete, cheers, read state, unread counts,
  older messages on scroll).
- Pengumuman (create, recipients, close, comments, read by), Dokumen & File (folders, documents with versions,
  files), comment threads and cheers on all of them.
- Notifications (bell, page, preferences) for every kind listed above except reminders.
- "Jadikan tugas" and "Jadikan pengumuman" from chat messages, with the system line and the link back.
- Quick create for announcements and documents.
- Ringkasan page; Beranda sources for mentions, replies, unread announcements (inline 👍), and unread chats, with
  inline Balas.
- **Done when**: two browsers see each other's messages, card moves, and notifications within a second, without a
  reload, and a socket never receives an event about an item its user cannot see (tested).

### Phase 3: schedules and automation

- Scheduler (`rt_jobs`, alarm, retries, catch-up).
- Jadwal (events, repeats, exceptions, participants, reminders, comments per occurrence), Jadwal Saya, ICS feed.
- Pertanyaan (check-ins, rounds, answers, reminders).
- Recurring cards (Ulangi) with all options; due-date reminders; announcement auto-close; file purge; retention
  sweep.
- Quick create for events; Beranda sources for open check-in rounds (inline Jawab) and today's events.
- **Done when**: with a fake clock in tests, a weekday check-in opens rounds Monday to Friday only, a daily recurring
  card produces one card per day with a dated name and copied options, a missed week catches up with one card, and
  every job survives a backup running at the same time.

### Phase 4: reports, activity, access, search

- Laporan Kinerja (person, team, comparison, "Rapor saya", CSV), its pure scoring tests.
- Aktivitas page with filters; activity retention.
- Item-level access overrides and their UI (per card, post, event, check-in, doc).
- Search (FTS5 spike first; fallback), top-bar box and results page.
- Leader rhythm on Beranda: Rencana minggu ini (Mondays), Tinjau minggu ini (Fridays), Tindak lanjuti from report
  rows.
- Quick create free-text parsing (`quickparse.ts`: Indonesian dates and times, `@name`, `#label`, shown as chips).
- **Done when**: a seeded month of demo data (`bun run seed:demo`) gives reports that match hand-computed values, and
  search returns only items the searcher may see.

### Phase 5: integrations (optional, each behind a setting)

- **Open API** under a `serverApi` prefix `/api/v1`: bearer keys (`rt_company_…` bound to one room with scopes, or
  `rt_user_…` acting as the user), hashed, shown once; endpoints for rooms, lists, cards (create, update, move, copy,
  archive, bulk), checklists, comments, labels, members, my tasks; per-key rate limits by tier; docs page in the app.
- **Email** (the starter's `mail` plugin: the company's own SMTP server set in Pengaturan > Email, outbox with
  retries in `mail_outbox`): invitations (built: optional per invitation, resend emails the new link, status shown);
  later a daily digest of unread notifications and check-in rounds, with an unsubscribe link per kind.
- **Web Push**: VAPID keys as settings (generated), service worker registered in the `start` hook, RFC 8291 payload
  encryption with Web Crypto, quiet hours, per-device subscriptions.
- **PWA** (built 2026-11-19): installable app, offline read of the last opened board and chats (pattern of
  `catatbareng`'s offline mode), writes require a connection.
  - The manifest is dynamic (`/manifest.webmanifest`, `logo.ts` `manifestOf`): `name` = the company name
    (`site.title`), `short_name` = setting `ruangtim.appShortName` (≤ 12, empty = the company name), icons = the
    company logo or the default icons in `public/icons/`. `src/project/head.tsx` links it and sets the apple icon,
    title, and theme color.
  - Logo: Pengelolaan > Logo & aplikasi (`/admin/aplikasi`) and a setup step on Beranda (`app/AppIdentity.tsx`). The
    browser draws four PNGs (`LOGO_SIZES`: transparent 192/512, maskable 512 and apple 180 on a chosen background
    inside the safe zone); `POST /api/admin/ruangtim/logo/upload` checks each is a PNG of its size, stores
    `company/logo-<name>.png` in R2, and records the version (upload time) in the hidden public setting
    `ruangtim.logo`; `DELETE /api/admin/ruangtim/logo` goes back to the default. Served publicly at
    `/logo/<name>.png?v=<version>` (immutable cache). Not in backups (R2, like files).
  - Installed apps do not refresh name and icon reliably (Android after days, iOS never): every place that edits
    them shows `APP_IDENTITY_NOTE` ("set once, before sharing with the team").
  - Service worker `public/sw.js`: the `/app` shell (only a page with the `ruangtim-shell` marker, network first) and
    hashed assets (cache first, kept as they load). Never API answers. Registered in production builds only.
  - `app/offline.ts`: one user's copy in IndexedDB (`ruangtim-offline`): the user, and the answers in
    `offline-keys.ts` (me, people, home, rooms, conversations, Tugas Saya; the last 8 rooms, 3 boards, 10 chats).
    Starting without a connection uses the stored user (`offlineUser`) and puts the answers back into the query
    cache. A refetch that fails for the network keeps the shown data (`keepDataWhenOffline`); a banner says the
    copy is shown. Writes fail with an Indonesian message (`translateNetworkErrors`); nothing is queued.
  - Logging out, another account, an ended session, or setting `ruangtim.offline` off deletes the copy and the
    cached shell (off also unregisters the worker).
- Release tag and installer listing (`src/project/installer.json`).
- **Done when**: an n8n workflow creates a card from a form through the API, an invited person receives the email,
  and a phone with the app closed receives a push for a mention.

## Free plan budget

Check the current limits in Cloudflare's documentation before each release; the design assumes:

- Worker CPU per request is small: routes only parse, check, and call `Db`; heavy work (reports, search, recurrence)
  runs in the Durable Object.
- Requests per day: chat over WebSocket costs far less than polling; the client never polls when the socket is open,
  and lists that change by themselves refresh on socket events, not timers.
- Durable Object storage: messages, comments, and activity grow without bound; retention settings and the version
  cap keep the database small. Files never go into SQLite.
- Backups hold writes up to 10 s: chat sends during a long backup show "Sedang membuat backup database…" and retry
  automatically.
- Uploads: limited by the request body size; the default 25 MB keeps uploads responsive.

## Testing

- Unit tests for every pure module (access matrix, recurrence, positions, rich text validation, scoring, ICS).
- API tests per feature with three accounts (owner, manager, member) and a removed account: each action allowed and
  forbidden per the matrix; secret items invisible; 404 for items in rooms one does not belong to.
- Realtime tests: a socket for each account, a write by one, and the events each receives (pattern of
  `catatbareng/expenses-realtime.test.ts`).
- Scheduler tests with a fake clock, and with the backup lock held.
- The shared starter tests through `src/project/testing.ts`.
- A manual checklist per phase in `PLAN.md`.

## Out of scope

Multiple companies per Worker, a company switcher, subscriptions and billing, native Android or iOS apps, two-way
Google or Apple Calendar sync, video or voice calls, typing indicators, time tracking and timesheets, Gantt charts
and task dependencies, custom fields, automations beyond recurring cards and check-ins, guest or client accounts,
SSO and 2FA, end-to-end encryption, message retention per conversation, an admin view of direct messages,
translations, AI features.

# PosJaga Spec

Daily shift reports for security guards: officers fill them in on a phone, with or without a connection; admins read
reports, guests, and incidents in the browser. One Worker, database, and R2 bucket per institution.

PosJaga rebuilds `darsya-satpam` (Waku, commit `93195ae`; "the old app" below) on this starter. The features stay the
same; section 10 lists what changes on purpose. The old app is not in production, so **no data is imported** and the
schema starts clean. Its code belongs to the user and may be copied freely. Never copy its `sites/` files or any
account id.

Steps and status: [PLAN.md](./PLAN.md). Where the work stands: [HANDOFF.md](./HANDOFF.md).

## 1. Decisions

| Topic | Decision | Source |
|---|---|---|
| Name | PosJaga; Worker `posjaga`, class `PosjagaDb`, plugin `posjaga` | user |
| Scope | Same features as the old app, plus the fixes in section 10 | user |
| Old data | None imported | user |
| Login | Officers: username + 6-digit PIN. Admins: username + password, never a PIN | user; `memberPin: 6` (M1) |
| Reuse | Port old domain code and tests; take everything else from `main` or another branch | user |
| Roles | Starter `member` = Petugas, `admin` = Admin | user |
| Session | The starter's: 7 days from login (the old app ended after 12 idle hours) | user |
| Shape | One plugin, `src/features/posjaga/` | default, not discussed |
| Institution's deploy | The starter's `bun run deploy` and web installer replace `sites/*.jsonc` and the old deploy tool | default, not discussed |

## 2. People

- **Petugas** (`member`): runs a shift, records guests and incidents, reads own reports. Lands on `/app`.
- **Admin** (`admin`): reads every submitted report, records guest exits and incident updates without a shift, manages
  accounts and settings. Lands on `/admin` (filter `auth.homeAfterLogin`). An admin may also open `/app` and run a
  shift: shift rules depend on the account, not on the role.

## 3. Shift

- An officer has at most one open (`draft`) shift. It is identified by its id, never by a calendar date, so a night
  shift that crosses 00:00 stays one shift.
- **Schedule**: 1–6 slots `{ id, name, starts, ends }`, times `HH:MM`, names of at most 30 characters. The post is always
  guarded: each slot ends when the next one starts, and a single slot lasts the whole day (`ends` equal to `starts`).
  Default: Pagi 06:00–14:00, Siang 14:00–22:00, Malam 22:00–06:00.
- The admin does not type a schedule: they pick 1 to 4 shifts and when the first starts, and `splitDay` fills in names and
  equal hours. Names and start times can then be changed; end times follow. A schedule saved with gaps (version 0.1.0)
  keeps working and is joined when an admin next saves it.
- The start screen proposes the slot running now, or the next one in a gap. The officer may pick another.
- **A shift copies the slot's name and hours when it starts.** Later schedule changes never alter a report. The op
  carries the device's copy of the slot: the server uses its current schedule first, then that copy when the slot was
  removed while the device was offline.
- Report sections:
  - **A. Kondisi pos**: six items with two choices each (lingkungan, gerbang, pagar, penerangan, pos, sarana).
  - **B. Aktivitas pengawasan**: a list of activities (gerbang, patroli, keluar-masuk, pemantauan, pengamanan) with
    date, time, and result aman/temuan. A finding needs a description; at most 1,000 characters. The officer may pick
    several at once: each becomes its own record with the same time, safe unless marked as a finding. None is picked
    beforehand.
  - **C. Tamu** (section 4) and **D. Kejadian** (section 5) live in their own tables, because they outlive a shift.
  - **E. Temuan dan kerusakan**: none, or findings, damage, and whom it was reported to.
- **Closing a shift** needs A filled in and E answered. The summary shows patrols, guests, and incidents. Guests still
  inside and open incidents are information only: they carry over to the next shift.
- GPS is recorded at start, at submit, and per incident. A refusal or an 8 s timeout stores null and never blocks.
- A submitted shift cannot change. "Terkirim" appears only after the server confirmed it.

## 4. Guests

- A visit: type (Wali santri, or Pihak luar/instansi), name (≤120), number of people (1–10,000), overnight or not,
  arrival time, note (≤1,000), up to 3 photos.
- The guest list is shared by all officers: everyone still inside, plus visits the current shift touched.
- Guests may leave in parts. `remaining = people - sum(exits)`. The server refuses an exit that exceeds it, precedes the
  arrival, or concerns a visit that is already empty.
- Overnight may be changed later; each change is kept. Setting the same value again writes nothing.
- A report shows guests as they were when the shift was submitted: later exits and overnight changes do not alter it.
- An admin may record exits and overnight changes without a shift (`shift_id` null, shown as "(admin)"). An admin's exit
  time may be at most 5 minutes in the future.

## 5. Incidents

- An incident: time, place (1–200), what happened (1–2,000), GPS, optional voice recording, up to 3 photos, and
  optionally a first update. The time is at most 5 minutes in the future and 7 days before the shift started. The form
  offers the five most recent places.
- Status only moves forward: Baru → Ditangani → Selesai, or Baru → Selesai. Each update has a status, a note (≤1,000), a
  time, and up to 3 photos.
- Any officer on duty may update an open incident, whichever shift recorded it.
- **A late officer update never fails because of the status**: it is stored in the timeline and the status stays. An
  admin's update to a finished incident is refused ("Kejadian sudah selesai.").
- Incidents and updates are never edited or deleted. A mistake is corrected with another update.

## 6. Offline and sync

This is the core of the app, and is built before most screens.

### Operations

- Every officer write is an operation `{ op_id, type, payload }` sent to `POST /api/posjaga/sync`. Types:
  `shift.start`, `section.save`, `shift.submit`, `guest.arrive`, `guest.exit`, `guest.overnight`, `incident.record`,
  `incident.update`. Ids are UUIDs made on the device.
- The server applies a batch in order, each op in its own `transactionSync` together with its row in `pj_applied_ops`,
  and answers one result per op. An op already applied answers ok and changes nothing.
- After a failed op the batch continues, except: a failed `shift.start` stops the batch, and `shift.submit` is refused
  when any op before it in the batch failed.
- A batch is at most 50 ops **and** 400 KB, below the starter's 512 KB JSON limit. One section is at most 64 KB.
- One payload spelling per field. The old aliases (`jenis`/`type`, `nama`/`name`, ...) are not ported.

### On the device

- IndexedDB `posjaga`: the last server snapshot (user, schedule, institution, shift, guests, incidents), the outbox, and
  files waiting to upload. All of it is keyed by user.
- **What the screen shows = snapshot + pending ops replayed on it** (the old `applyOpToDraft`). It is derived, never
  stored as a second truth, so discarding an op also undoes it on screen.
- Order of sending: ops, then files, then `shift.submit` alone, once nothing else is pending or failed.
- One tab sends at a time (Web Locks, with the old IndexedDB lease as fallback). Sending starts after a write, on
  `online`, when the page becomes visible, and from a "Kirim sekarang" button.
- A status line always tells the truth: Tersinkron, Mengirim, "N belum terkirim", Perlu masuk lagi, or Perlu diperiksa.

### The app without a connection

- A service worker keeps the `/app` shell and its hashed assets (production builds only). The shell holds no account
  data; a `<meta>` marker from `src/project/head.tsx` allows caching it. API answers are never cached by the worker.
- With `offlineUser`, reloading or reopening the app offline opens it with the stored user, and **every officer form
  works**, starting a new shift included.
- `/admin` needs a connection.

### When something goes wrong

- **Refused op** (two officers recorded the same exit, say): it moves to "Perlu diperiksa" with the server's reason.
  The officer may retry it, or discard it after a confirmation that names what is lost. Discarding also discards what
  depends on it (an arrival's exits, overnight changes, and photos; an incident's updates and files). A refused
  `shift.start` offers the same for the whole shift. Nothing is discarded automatically.
- **Session ended**: the outbox stays. After the same user signs in again, sending goes on.
- **Logout with unsent work**: a warning states the number. The user may cancel, or leave and keep the data on this
  device for the next login with that account. Logout never deletes unsent work.
- **Shared phone**: another account never sees, sends, or deletes the first one's outbox. The app says that unsent
  reports of another account are on this device, without showing them.
- **Storage full or private mode**: a write that cannot be stored is reported at once; the form stays open.

## 7. Photos and recordings

- Photos are shrunk on the phone (longest side 1,600 px, JPEG 0.8, plus a 320 px thumbnail), which also removes EXIF.
  Two buttons: Kamera and Galeri. At most 3 per visit, incident, or update.
- Recording: `MediaRecorder`, at most 10 minutes and 10 MB, one per incident. Speech-to-text (`id-ID`) is a separate
  button on place, description, and notes. It needs a browser that supports it and a connection; without them the
  button is hidden and typing still works.
- Files are in R2 (binding `FILES`), never public, under keys the server makes. `multipart/form-data` upload: photo
  ≤3 MB, thumbnail ≤300 KB, recording ≤10 MB. The file's first bytes decide its type.
- Upload needs the owner's own open shift and a visit, incident, or update recorded by that officer in it. Uploading the
  same id again replaces nothing that belongs to another record. If saving the row fails, the objects are deleted.
- Who may read a photo: admins and the uploader always; another officer while the guest is inside or the incident is
  open, or when that officer recorded it. A recording follows the incident's rule. Otherwise 404.
- Recordings answer single `Range` requests (iPhone needs them to play audio).
- Files are kept forever and are **not in the database backup**; the Backup page says so (`backupNote`).

## 8. Screens

Built from `src/ui/` on the starter's shell, with `mobileNav` as the phone's bottom bar. The old screens are the
reference for flow and wording, not for components.

| Path | Content |
|---|---|
| `/app` | No shift: start screen. On shift: 1. cek kondisi pos, 2. catat saat terjadi (patroli, tamu masuk/keluar, kejadian; open incidents), 3. tutup shift |
| `/app/close` | Closing questions, summary, submit. A page with the bottom bar, so a half-answered form can be left (the answers are kept) |
| `/app/guests` | Guests inside and this shift's visits; arrival, exit, overnight, detail |
| `/app/history`, `/app/history/[id]` | Own submitted reports |
| `/admin` | Open incidents, officers on duty, today's numbers. Refreshes every 20 s while visible, "Baru" since last seen |
| `/admin/reports`, `/admin/reports/[id]` | Submitted reports, filters (date, slot, officer), detail with audio, photos, map links, print view; delete a report |
| `/admin/guests` | Inside / finished / all; search and filters; record exit and overnight |
| `/admin/incidents` | Open / finished / all; filters; detail with timeline and update form |
| `/admin/schedule` | The shift schedule |
| `/admin/users`, `/admin/settings`, `/admin/brand`, `/admin/backup` | The starter's |

Phone bar: officers get Shift, Tamu, Riwayat; admins Beranda, Laporan, Tamu, Kejadian. The rest is under "Lainnya".
`/` redirects to `/app`. Plugins `home`, `notes`, and `mcp` are disabled.

Date filters use the viewer's local day: the browser sends the epoch seconds of its start and end.

## 9. Data

Prefix `pj_`. Times are integer epoch seconds. Ids are the device's UUIDs unless noted. `user_id` references `users(id)`
**without** cascade on every report table: the starter then refuses to delete an account that has history (409,
"Nonaktifkan saja") and reports stay whole.

| Table | Columns |
|---|---|
| `pj_schedule` | `position` PK, `slot_id` unique, `name`, `starts`, `ends` |
| `pj_shifts` | `id`, `user_id`, `slot_id`, `slot_name`, `starts`, `ends`, `started_at`, `status` draft/submitted, `submitted_at`, `received_at`, `data` JSON (A, B, E), `start_lat/lng`, `submit_lat/lng`, `updated_at`; unique `user_id` where draft |
| `pj_applied_ops` | (`user_id`, `op_id`) PK, `applied_at`; cascades with the user |
| `pj_visits` | `id`, `user_id`, `shift_id`, `type` guardian/external, `name`, `people`, `overnight`, `arrived_at`, `note`, `created_at`, `updated_at` |
| `pj_visit_exits` | `id`, `visit_id`, `user_id`, `shift_id` null = admin, `people`, `exited_at`, `note`, `created_at` |
| `pj_visit_stays` | `id`, `visit_id`, `user_id`, `shift_id` null = admin, `overnight`, `changed_at`, `created_at` |
| `pj_incidents` | `id`, `user_id`, `shift_id`, `occurred_at`, `place`, `description`, `status` new/handled/closed, `lat`, `lng`, `created_at`, `updated_at` |
| `pj_incident_updates` | `id`, `incident_id`, `user_id`, `shift_id` null = admin, `status` handled/closed, `note`, `changed_at`, `created_at` |
| `pj_files` | `id`, `user_id`, `shift_id`, `kind` photo/audio, `owner_type` visit/incident/incident_update, `owner_id`, `r2_key`, `thumb_key`, `mime`, `size`, `created_at` |

- `pj_applied_ops` stays in backups: without it a restored database could accept an old op again.
- Device clocks may be wrong. `started_at`, `submitted_at`, and event times are the device's; `received_at` and
  `created_at` are the server's. The report shows `received_at` when it is more than 10 minutes after `submitted_at`.
- Setting: `posjaga.institution` (text, ≤100), shown on the start screen and reports. The app's name is `site.title` and
  its icon comes from `brand`.

### API

| Route | For |
|---|---|
| `GET /api/posjaga/state` | Officer snapshot: institution, schedule, open shift, guests, incidents |
| `POST /api/posjaga/sync` | Operations |
| `GET /api/posjaga/reports`, `/reports/[id]` | Own reports |
| `PUT /api/posjaga/files/[id]` | Uploads: one route for photos and recordings, with `kind`, the record it belongs to, and `user_id` |
| `GET /api/posjaga/files/[id]` (`?thumb=1`) | Files |
| `GET /api/admin/posjaga/overview` | Admin home |
| `GET /api/admin/posjaga/reports`, `GET`, `DELETE /reports/[id]` | Reports |
| `GET /api/admin/posjaga/guests`, `POST /guests/[id]/exit`, `POST /guests/[id]/overnight` | Guests |
| `GET /api/admin/posjaga/incidents`, `/incidents/[id]`, `POST /incidents/[id]/updates` | Incidents |
| `GET`, `PUT /api/admin/posjaga/schedule` | Schedule |
| `GET /api/admin/posjaga/options` | Officers and slots for the filters |

RPC methods are prefixed `posjaga`. Another account's record answers 404.

### Deleting a report

Admins may delete a submitted report (trials, mistakes); an open shift is closed first. The shift is then as if it never
was: its guests, incidents, and files go, with what others added to those guests and incidents. Its exits, overnight
changes, and updates on other reports' records go too, so such a guest is inside again and such an incident gets the
status of the updates that are left. `pj_applied_ops` stays: a phone that repeats an old message brings nothing back.

## 10. Changes from the old app

Found by reading the old code. Each has a test in PLAN.md.

| Old behaviour | PosJaga |
|---|---|
| Reloading offline shows a fallback page; forms cannot be used | The app opens and works offline |
| A refused op can never be removed, and it blocks uploads and `shift.submit` for good | "Perlu diperiksa": retry or discard |
| Guest queries bind one parameter per visit; SQLite in Durable Objects allows 100 per query, so more than 100 listed visits fails | Ids are passed as one JSON value (`json_each`) |
| Logout does not mention unsent reports | Warning with the number; data is kept |
| A batch counts ops, not bytes | Also limited to 400 KB |
| Section contents are stored as sent | Checked against the contract |
| Submit time is only the device's | `received_at` is stored too |
| Only the app's code allows one open shift per officer | Also a unique index |

Left out on purpose: the `audit_log` table (never shown anywhere; exits and updates already record who and when), the
"buka kunci" button (the starter's login limits reset after 15 minutes), and the old deploy tool.

## 11. Needed on `main` first

Each is its own pull request to `main` with the old behaviour as default, then `sync-main`.

- **M1. PINs for members** (https://github.com/websiap/starterkit/pull/19). `ProjectConfig` option `memberPin: 6`: a
  member's password must be exactly six digits, with a numeric keypad, and every screen says "PIN". Admins keep a
  password. Changing an account's role asks for a new temporary PIN or password. Ten wrong logins per name in 15 minutes
  are allowed, not 50, because a PIN has only 1,000,000 values; this also applies to admins' names, so that the answer
  does not tell which names are admins. The cost: someone who knows a username can lock it for 15 minutes.
- **M2. Names set by an admin** (https://github.com/websiap/starterkit/pull/20, on top of M1). Admins set
  `display_name` when they add an account and may change it later. Without a name, reports show the username.

Both are on `main` since 2026-12-14.

## 12. Reuse map

Old paths are in `darsya-satpam`.

| Piece | Take from |
|---|---|
| Schedule, sections, guest and incident rules, ops validation | old `src/lib/shift.ts`, `incident.ts`, `validate.ts`, `src/server/ops.ts` |
| SQL of `applyOps`, guests, incidents, reports | old `src/server/db.ts` (to `server.ts` files, English column names) |
| Outbox, replay, drain order, tab lock | old `src/lib/idb.ts`, `send.ts` and `sync.test.ts`, `photo-sync.test.ts` |
| Service worker, shell marker, `offlineUser`, `session`, `logout` hooks | `usecase/catatbareng`: `public/sw.js`, `offline.ts`, `client.ts`, `src/project/head.tsx` |
| Refetch that keeps data when offline | `usecase/ruangtim`: `app/offline.ts` (`keepDataWhenOffline`) |
| Shrinking photos, voice, speech, GPS | old `src/lib/image.ts`, `photo.ts`, `gps.ts`, `transcript.ts`, `components/officer/voice.ts` |
| R2 upload checks, byte sniffing, serving | `usecase/event`: `media.ts`; range answers from old `_api/api/audio/[id].ts` |
| Lists, drawers, forms, dialogs, stat cards | `main`: `src/ui/`, `listPage()` |
| Accounts, settings, backup, logo, install | `main` |

Copied code follows this repository's rules: English names, `/** @jsxImportSource react */`, no SQL in routes, tests in
Vitest (the old ones use `bun test`).

## 13. Acceptance

1. Sending the same batch twice changes the data once.
2. With the network off: reload the app, start a shift, fill A, B, and E, add a guest with a photo and an incident with
   a recording, and close the shift. After reconnecting, everything arrives once, and "Terkirim" appears only then.
3. Two officers offline record the exit of the same guest. The second one is refused, can be discarded, and that
   officer's shift can then be closed.
4. A night shift over 00:00 is one report, and a schedule change during it does not alter its name or hours.
5. An incident from shift 1 is updated by another officer in shift 2. A late "Ditangani" after "Selesai" is kept in the
   timeline without changing the status.
6. Officer B cannot read officer A's report, or A's files outside the rules in section 7 (404).
7. The session ends while offline: after signing in again, nothing is lost. Another account on that phone neither sees
   nor sends that data.
8. 150 visits inside: the officer's list, the admin's list, and a report still open.
9. Deleting an officer who has reports is refused; deactivating works, and the reports keep the name.
10. A backup restored into an empty Worker has every report, and the Backup page explains that photos and recordings are
    separate.

## 14. Not now

Excel/CSV export, WhatsApp or push notifications, a dashboard over several institutions, deleting old files
automatically, photos added by admins, configurable report items and guest types, background sync while the app is
closed.

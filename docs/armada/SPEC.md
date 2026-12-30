# Armada: requirements and design

Status: approved by the user on 2026-12-25. Approval covers this document, not the build.

Armada is for one office whose employees share its vehicles. An employee books a car for office work (Dinas) or private use (Pribadi), an admin approves or rejects, and everyone sees in one calendar which car is out and when. It replaces an earlier private app for the same purpose; only its behaviour was studied, and nothing of its code, text, data, or organisation is here. It is not a rental to the public.

Companions: [`spec-interactive.html`](spec-interactive.html) (overview and rule simulator, in Indonesian) and [`prototypes/`](prototypes/index.html) (only the template's example: the user skipped prototypes). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

In scope for version 1:

- Cars: name, plate number, seats, fuel, features, notes, available or not.
- Booking in three steps (time, free car, details), and booking again from an ended booking.
- Approval: approve, reject, cancel, reopen, change, finish, each kept in the booking's history.
- Calendar of all bookings (month, week, list) and a home page with key figures.
- In-app notifications.
- A monthly usage report, with CSV.
- Accounts made by an admin; sign-in with a phone number.
- The time zone as a setting: WIB, WITA, or WIT.
- Installable on a phone, with a bottom bar.

The app's language is Indonesian (`id-ID`). One office per installation; another office installs its own.

Out of scope unless the user asks:

- Later, by the user's decision: email, reminders, car photos, drivers, a log of real kilometres, maintenance.
- Noticing that a car came back late (section 5).
- Data from the earlier app: a new installation starts empty.
- Signing in as another user, self-registration, several offices in one installation, repeating bookings, costs and fuel money, MCP tools.

### Where we deliberately differ from the earlier app

- One overlap rule everywhere (section 6). There, the list of free cars and the save used different rules, reopening checked nothing, and two people sending at the same time could both get the car.
- A booking ends by itself (section 5). There, one that nobody finished stayed approved for ever.
- Rebooking follows every rule of a new booking. There, it accepted a past time and an unavailable car.
- A duration button sets exactly the hours it names, and a duration shows its minutes.
- Employees cancelling a booking do not erase the admin's note: notes live in the history.
- Bookings are never deleted, only cancelled.

## 2. Roles and access

Roles are the starter's: `admin` ("Admin") and `member` ("Pegawai"). Access is decided inside the Durable Object. A booking the caller may not open answers 404, like one that does not exist.

| Role | Sees | Changes |
|---|---|---|
| Pegawai | Own bookings in full, with history. Of other people's bookings only the calendar fields: car, time, booker's name, Dinas/Pribadi, and whether it is waiting, approved, or finished. The home page's figures. Free cars while booking. | Books for themselves; cancels and finishes own bookings; own notifications; own name and password. |
| Admin | Everything: all bookings in full, cars, the report, accounts, settings, backup. | All of the above, and: books for any active account; approves, rejects, cancels, reopens, changes, and finishes any booking; manages cars and accounts. An admin may approve their own booking. |

- **The calendar never carries more than its fields.** The API answers another person's booking without its destination, distance, notes, and history, not only the screen. An admin gets a link to the detail page.
- **A name, never a phone number.** The login is a phone number, so a booker without a display name appears to employees as "Tanpa nama"; admins see the number.

### Accounts

- An admin makes each account on the "Pengguna" page (`/app/pengguna`: the starter's page and dialogs, with the phone number under each name): phone number, display name, role, and a temporary password that must be changed at the first sign-in.
- The phone number is the starter's username, stored as digits: `0812…`, `+62 812…`, and `62812…` are one account (`6281234567890`). A value with letters passes as typed, so the first admin may use a plain name. Label "Nomor telepon", phone keyboard.
- The page's search finds a name or a number, whole or in part, typed any of those ways, with spaces or dashes (`GET /api/admin/armada/users`, admins only). "Pemesan" in Pesan Mobil searches the same way.
- Public signup is off, and its setting is hidden.
- There is no Google login: accounts have no email, so no Google account belongs to one, and "Google-only" would shut every employee out. Its settings are hidden, refused by the API, and a value saved in 0.1.0 does not count.
- Passwords have at least 8 characters, and a session in use lasts 30 days.
- An account with bookings cannot be deleted; the starter already answers "Akun masih dipakai data lain dan tidak dapat dihapus. Nonaktifkan saja." Switching one off: section 8.

## 3. Data model

One plugin, `armada`. Its tables start with `armada_`. Instants are UTC ISO strings of one fixed form (`2027-03-10T02:00:00.000Z`), so they compare as text. Calendar days and wall-clock times exist only in the office's time zone (section 4) and are never stored.

### `armada_cars`

| Column | Rule |
|---|---|
| `id` | integer key |
| `name` | 1–100 characters |
| `plate` | stored in capitals with single spaces (`b 1234  xy` → `B 1234 XY`); 1–15 characters; unique without its spaces (`B1234XY` is the same plate) |
| `seats` | whole number, 1–60 |
| `fuel` | `bensin`, `solar`, `listrik`, `hibrida`, or null |
| `features` | JSON list out of a fixed set: AC, Radio, Bluetooth, USB |
| `notes` | up to 1,000 characters, shown to whoever books the car |
| `available` | 0 or 1 |
| `created_at` | instant |

### `armada_bookings`

| Column | Rule |
|---|---|
| `id` | integer key |
| `user_id` | the booker; references `users` without a cascade |
| `car_id` | references `armada_cars` without a cascade |
| `starts_at`, `ends_at` | the planned time, on whole minutes; `ends_at > starts_at` |
| `held_until` | when the booking stops holding the car: `ends_at`, or the minute it was finished early; `starts_at <= held_until <= ends_at` |
| `purpose` | `dinas` or `pribadi` |
| `destination` | "Tujuan", 1–500 characters |
| `distance_km` | estimate for the whole trip, whole number 1–10,000, or null |
| `status` | `pending`, `approved`, `rejected`, `cancelled`, `finished` |
| `created_at` | instant |

Indexes: `(car_id, starts_at)`, `(starts_at)`, `(user_id, starts_at)`, `(status, ends_at)`.

### `armada_booking_logs`

`id`, `booking_id`, `actor_id` (null: the app itself, shown as "Sistem"), `action` (`created`, `approved`, `rejected`, `cancelled`, `reopened`, `changed`, `finished`), `note` (up to 500 characters, or null), `created_at`. Append only.

### `armada_notifications`

`id`, `user_id` (cascade), `booking_id`, `kind`, `actor_id`, `created_at`, `read_at`. The newest 100 per person are kept.

## 4. Time

- **Setting `armada.timezone`** ("Zona waktu", section "Pemesanan"): WIB (`Asia/Jakarta`, the default), WITA (`Asia/Makassar`), WIT (`Asia/Jayapura`). Its description: "Menentukan jam pesanan dan pergantian hari di seluruh aplikasi. Atur sebelum pesanan pertama: jam pesanan yang sudah ada ikut bergeser." (An instant stays the same instant; its clock reading changes.)
- The browser sends wall-clock times (`2027-03-10T09:00`); only the server turns them into instants, with the setting. Every screen, the CSV, and "hari ini" use the setting too, never the device's zone or UTC. Times carry the zone's short name (`09.00 WIB`) in the form and on the detail page.
- Days, weeks (Monday first), and months start at 00.00 in the office's zone. A month's range is `[first day 00.00, first day of the next month 00.00)`.
- "Now" is read once per request, inside the Durable Object method, and used for every rule of that request.

## 5. Statuses

Five statuses are stored. Two more are worked out when read: **time never writes**.

| Shown | Stored | When |
|---|---|---|
| Menunggu | `pending` | now is before `ends_at` |
| Kedaluwarsa | `pending` | now is `ends_at` or later |
| Disetujui | `approved` | now is before `ends_at`; from `starts_at` on it also carries the mark "Sedang berjalan" |
| Selesai | `approved` | now is `ends_at` or later: it finished by itself |
| Selesai | `finished` | somebody finished it early |
| Ditolak | `rejected` | |
| Dibatalkan | `cancelled` | |

**Finishing by itself, on the Free plan.** One function maps `(status, starts_at, ends_at, now)` to the shown status; one SQL fragment does the same for lists, tabs, and the report ("Selesai" is `status = 'finished' OR (status = 'approved' AND ends_at <= now)`). There is no alarm, no scheduled job, and no write on a read. The history shows a last line "Selesai otomatis" (or "Kedaluwarsa") at `ends_at`, made while reading. Nobody is notified, since nobody acted.

**A car returned late is not noticed in version 1.** The booking ends at its planned time and the car counts as free from then on, wherever it is. Whoever needs longer asks an admin to move the end before it passes (section 6).

**A booking that is still waiting**:

- *When its start passes*, it stays "Menunggu", keeps holding the car, and carries the mark "Lewat waktu mulai". An admin may still approve it: short-notice trips often start before the admin looks. The booker may still cancel it.
- *When its end passes*, it becomes "Kedaluwarsa". Nobody can approve, reject, cancel, change, or reopen it; "Pesan Ulang" makes a new one.

### Who may do what

| Action | From | Who | Conditions |
|---|---|---|---|
| Setujui | Menunggu | admin | section 6; note optional |
| Tolak | Menunggu | admin | reason required |
| Batalkan | Menunggu; Disetujui before its start | booker | no reason asked |
| Batalkan | the same | admin, someone else's booking | reason required, for Pribadi and Dinas alike |
| Selesaikan | Disetujui, from its start to its end | booker or admin | section 7 |
| Ubah | Menunggu, Disetujui | admin | section 6 |
| Buka lagi | Ditolak, Dibatalkan, before the start | admin | section 6; becomes Menunggu |
| Pesan Ulang | Selesai, Kedaluwarsa, Ditolak, Dibatalkan | booker or admin | opens the form, filled in; section 7 |

- An approved booking that has started is finished, not cancelled: the car was held.
- Dinas never pushes Pribadi aside by itself. An admin who needs the car cancels the Pribadi booking with a reason; the time is then free for anyone.
- Any other move answers 409 "Status pesanan sudah berubah. Muat ulang halaman ini."; a missing reason answers 400 "Alasan wajib diisi.".

## 6. Overlap: one rule

**A booking holds its car during `[starts_at, held_until)` while its stored status is `pending`, `approved`, or `finished`.** `rejected` and `cancelled` hold nothing.

**Two times of one car collide when `a.start < b.end` and `b.start < a.end`.** Touching times do not collide: one booking may end at 12.00 and the next start at 12.00.

The rule needs no "now": an ended booking lies in the past, where nothing new can start. It is written once, as one SQL fragment, and used by all of:

1. the list of free cars in the form;
2. saving a new booking, "Pesan Ulang" included (it is the same method);
3. approving (the booking itself left out);
4. reopening (itself left out);
5. changing a car or time (itself left out).

First come, first served: a waiting booking holds the car as much as an approved one.

**Atomic.** Each of 2–5 is one `Db` method, wrapped in `write(...)`. It reads "now", checks every condition, and writes the booking, its log line, and its notifications in one `transactionSync`, without an `await` in between. The free-car list is only a help: the save checks again.

### Conditions of a new booking

| Condition | Answer when it fails |
|---|---|
| The start is not before the current minute | 400 "Waktu mulai sudah lewat." |
| The end is after the start | 400 "Waktu selesai harus setelah waktu mulai." |
| At most 30 days long | 400 "Pesanan paling lama 30 hari." |
| Starts within 365 days from now | 400 "Pesanan paling jauh 1 tahun ke depan." |
| The car exists and is available | 409 "Mobil ini sedang tidak tersedia. Pilih mobil lain." |
| The booker's account is active | 409 "Akun pemesan tidak aktif." |
| No collision | 409 "Mobil ini sudah dipesan pada waktu itu. Pilih mobil atau waktu lain." |

- The 30 days also bound the collision query: only bookings of that car starting at most 30 days before the new start can reach it.
- **Approving** asks: not ended, car available, no collision. By the rule above a collision cannot exist then; the check stays as a guard.
- **Reopening** asks all conditions again. A booking whose start has passed is refused with "Waktu mulai sudah lewat. Gunakan Pesan Ulang.".
- **Changing** may touch the car, times, purpose, destination, and distance, not the booker. All conditions apply to the new values, with three allowances: a start left as it was may lie in the past; a car left as it was may be unavailable; once an approved booking has started, only the end, destination, purpose, and distance can change ("Pesanan sudah dimulai. Hanya waktu selesai dan rincian yang bisa diubah."), and the new end lies after now ("Waktu selesai sudah lewat."). A change keeps the status: an approved booking stays approved. Its history line lists what changed, with the old and new car and time.
- One person may hold two cars at the same time.

## 7. Booking screens

### Pesan Mobil (`/app/pesan`)

1. **Waktu**: duration buttons 1, 3, 6, 12 jam, 1, 2, 3 hari, and "Lainnya"; start date and time; end date and time. A button sets the end to exactly start plus that duration, and moving the start keeps it. Default: 3 jam from the next full hour in the office's zone.
2. **Mobil**: the free, available cars for that time, with plate, seats, fuel, features, and notes. None: "Tidak ada mobil yang kosong pada waktu itu." with a way back to step 1. Going back and changing the time drops a car that is no longer free.
3. **Rincian**: Dinas or Pribadi (nothing chosen beforehand), destination, estimated distance (optional). Admins also have "Pemesan", themselves by default. (It replaces changing the booker afterwards.)

A collision at the save returns to step 2 with the message and a fresh list; nothing typed is lost. Success opens the booking, which is "Menunggu", an admin's own too.

**Pesan Ulang** opens this form with the same car, duration, purpose, destination, distance, and booker, and an empty start. A car that is not free or not available for the new time is simply not offered.

### Pesanan Saya (`/app/pesanan`) and Semua Pesanan (`/app/semua-pesanan`, admins)

- Tabs: Menunggu, Disetujui, Selesai, Ditolak, Dibatalkan, Kedaluwarsa, Semua. The first two show their number. Newest booking first; sort by start; paged.
- "Semua Pesanan" adds search by booker (name, or phone number typed any way of section 2) and car, and filters by car and purpose. Its first tab is the approval queue, earliest start first, with "Setujui" and "Tolak" on each row.

### Detail (`/app/pesanan/:id`)

One page for the booker and admins: every field, the allowed actions, and the history (who, when, action, note). An approved or waiting booking of a car that is now unavailable carries "Mobil sedang tidak tersedia".

**Finishing early** sets `held_until` to the current minute, so the rest of the time is free at once, in the same write. The page then shows both: "Selesai 10.24 (rencana 12.00)". Before the start it is refused: "Pesanan belum dimulai. Gunakan Batalkan.".

## 8. When a car or an account is switched off

**A car made unavailable** keeps its bookings: a car in the workshop today may be back for next week's trip.

- From then on nobody can book it, and its waiting bookings cannot be approved, only rejected or cancelled.
- Approved bookings stay valid and keep holding it.
- Before saving, the admin sees the car's bookings that have not ended ("Mobil ini masih punya 3 pesanan") with links, to cancel or move them one by one. Saving is allowed either way.
- Made available again, everything goes on as before.

**An account switched off** frees the cars it holds, in the same `Db` call:

- Its waiting bookings that have not ended, and its approved ones that have not started, become "Dibatalkan" with a history line by "Sistem": "Akun pemesan dinonaktifkan.".
- An approved booking under way stays: the car is out. It ends by itself, or an admin finishes it.
- Switching the account on again does not restore them; an admin may reopen them one by one, under section 6.

This runs in the plugin's `afterWrite` hook after the starter's `updateUser`, and touches only bookings whose booker is inactive, so running it twice changes nothing more.

## 9. Cars (`/app/mobil`, admins)

List with search and a filter on availability; add and change in a side sheet; a car's own bookings on its detail.

- 409 "Nomor polisi sudah dipakai mobil lain."; 400 "Nama wajib diisi.", "Nomor polisi wajib diisi.", "Jumlah kursi harus 1 sampai 60.".
- A car without bookings can be deleted. One with bookings cannot: 409 "Mobil ini punya riwayat pesanan. Tandai tidak tersedia saja.".

## 10. Calendar (`/app/kalender`)

- Views Bulan, Minggu, and Daftar; previous, next, "Hari ini"; a filter by car. Phones open on Daftar, wider screens on Bulan.
- Shows bookings that are Menunggu, Disetujui, or Selesai. Ditolak and Dibatalkan are not shown, nor Kedaluwarsa.
- A booking appears on every day it touches in the office's zone, also when it began before the range on screen. One finished early appears until `held_until`. One that ends at 00.00 is not shown on the day that then begins.
- Each entry: car, time, booker's name, a Dinas/Pribadi label, and a colour with a text label for the status. Own bookings read "Anda". Names are never cut off: they wrap. Below 1024 px the month's cells have no room for names: they show coloured bars, and a tap on a day lists its bookings under the month (on wider screens it opens the week). A click on a booking opens the detail page for the booker and admins, and a small card with the same fields for everyone else.
- One request covers at most 62 days; more answers 400 "Rentang terlalu panjang.".

## 11. Home (`/app`)

- A button "Pesan Mobil", and the person's running and next bookings.
- Admins: the number waiting for approval, linked to the queue.
- Figures for everyone, without names: Total mobil, Sedang dipakai (approved and under way), Pesanan mendatang (Menunggu and Disetujui not yet started), Rata-rata durasi.
- Two charts, with a bar per name: Mobil terpopuler (the five most booked) and Status mobil (Dipakai, Tersedia, Tidak tersedia, right now).
- Average and most booked count approved and finished bookings that started in the last 30 days. The figures are kept in the Durable Object's memory for at most one minute and dropped at every write of the plugin.

`/` and `/admin` lead to `/app`.

The sidebar has three groups: "Menu" for everyone (Beranda, Pesan Mobil, Pesanan Saya, Kalender), and for admins "Pengelolaan" (Semua Pesanan, Mobil, Pengguna, Laporan), all under `/app`, and "Sistem" (Pengaturan, Logo & aplikasi, Backup), the starter's pages under `/admin`. An employee who opens an admin page's address gets the 404 page. A booking's page sits under "Pesanan Saya" (`/app/pesanan/:id`), or for an admin under "Semua Pesanan" (`/app/semua-pesanan/:id`), so that the right entry is highlighted; somebody else's booking always moves to the second.

## 12. Notifications

A bell in the top bar with the unread number, and a list; each entry opens its booking and is then read. "Tandai semua dibaca". Written in the transaction of the change; nobody is told of their own action.

| Kind | To |
|---|---|
| New booking waits for approval | every active admin |
| Approved; rejected; reopened; changed; finished by an admin | the booker |
| Cancelled by an admin | the booker |
| Approved booking cancelled by its booker | every active admin |
| Booked for you by an admin | the booker |

A rejection or cancellation shows its reason. The number refreshes when a page opens and when the window gets the focus again, at most once a minute; there is no timer and no socket.

## 13. Usage report (`/app/laporan`, admins)

Pick a month; one row per car (cars without use included) and a total:

- **Pesanan**: bookings that started in the month.
- **Jam Dinas, Jam Pribadi, Total jam**: the time within the month, from `starts_at` to `held_until`, for a running booking to now. A booking across two months is split between them.
- **Perkiraan km**: the estimates of the bookings that started in the month.

Counted: approved and finished bookings that have started. Hours have one decimal, worked out from minutes, and a total is the sum of minutes, not of rounded hours.

**CSV** (`armada-2027-03.csv`): one line per booking counted in that month: car, plate, booker, Dinas/Pribadi, destination, start, end (as held), status, hours and minutes in this month (the minutes add up to the table's totals exactly), estimated km (blank when it started in an earlier month). Times are in the office's zone; the zone is in the column heading. A cell that a spreadsheet would read as a formula is made plain text. The CSV holds the bookings; the table itself has a "Salin" button.

## 14. Decisions (user, 2026-12-25)

1. **Version 1 is what the earlier app really had, with its mistakes fixed and without signing in as another user**, plus plate number, seats, in-app notifications, and a monthly report with CSV. Later: email, reminders, photos, drivers, kilometre log, maintenance.
2. **No data comes from the earlier app.** Installations start empty.
3. **Admins make the accounts**; employees sign in with a phone number and a temporary password.
4. **A waiting booking holds the car**, first come first served. Dinas does not push Pribadi aside; an admin may cancel a Pribadi booking and must give a reason.
5. **A booking finishes by itself when its time is over.** The booker or an admin may finish it earlier once it has started; the rest is free at once.
6. **Every employee sees car, time, booker's name, and Dinas/Pribadi in the calendar.** Destination and notes are for the booker and admins. Rejected and cancelled bookings are not shown.
7. **The time zone is a setting**: WIB, WITA, WIT; WIB by default. Calendar days are counted in it, in code and in tests.
8. **One office per installation, and every booking needs an admin's approval**, Dinas and Pribadi alike.

Decided with the approval of this document (user, 2026-12-25); these were proposals until then:

9. **An admin may approve a booking after its start, until its end**; meanwhile it holds the car. Past its end it is "Kedaluwarsa" (5).
10. **A car made unavailable keeps its bookings**; the admin decides one by one (8).
11. **Switching an account off cancels its bookings that have not started**, waiting or approved (8).
12. **An account's phone number cannot be changed in version 1**: the old number keeps working as a login, or the admin makes a new account (15).
13. **Small choices**: "Tanpa nama" for a booker without a name, 8-character passwords, 30-day sessions (2); a reason for every rejection and for cancelling Dinas (5); the 30-day and one-year limits (6); "Pemesan" for admins (7); expired bookings left out of the calendar (10); figures over 30 days (11); the bell without a timer (12); the CSV with one line per booking (13).
14. **No prototypes**: the build starts from this document.
15. **A car returned late is not noticed in version 1**: the booking ends at its planned time (5).

## 15. Reuse and limits

- **Starter**: accounts, settings, lists, `mobileNav`, install on a phone, `StatCard`, `DataTable`, `FormSheet`, `CopyTsv`, `src/ui/period.ts`, backup.
- **Copied with their tests, never imported**: `usecase/bimbel` `time.ts` (`zonedInstant`, `addDays`) and the test clock `travel`; `usecase/donations` `whatsapp.ts` (phone login); `usecase/ruangtim` `app/events/Calendar.tsx` and `monthGrid`; `usecase/urunjawab` `notifications.ts` and its bell; `usecase/absensi` `reports/csv.ts` (`csvCell`, `toCsv`).
- **No starter change is needed.** No R2, no alarm, no new secret or binding.
- **Free plan**, for an office of 100 people, 20 cars, and 40 bookings a day: a booking's whole life writes some 30 rows with indexes, so about 1,200 of 100,000 a day. A calendar month reads at most about 3,000 rows and a free-car list about 1,200; 300 of each a day are about 1.3 of 5 million.
- The phone number of an account cannot be changed: the starter has no such action (decision 12).

## 16. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check. Tests about days or months hold the clock still, some of them between 00.00 and 07.00 WIB, when UTC is still on the day before; none works out "today" in UTC.

| Id | Check |
|---|---|
| TC-01 | `0812-3456-7890`, `+62 812 3456 7890`, and `6281234567890` sign in to one account; signup is refused and its setting cannot be saved. |
| TC-02 | A member gets 403 on every admin route, and 404 for reading, cancelling, or finishing another person's booking. |
| TC-03 | A plate that differs only in capitals or spaces (`b 1234 xy`, `B1234XY`) is refused; seats outside 1–60 are refused. |
| TC-04 | A car without bookings is deleted; one with bookings is not. |
| TC-05 | With the clock at 00.30 WIB, a booking for 01.00 "today" is accepted and lands on that WIB day in the calendar; the same holds in WIT at 00.30 WIT. |
| TC-06 | One wall-clock time gives instants one hour apart in WIB and WITA; changing the setting keeps stored instants. |
| TC-07 | Collisions: starting within, ending within, containing, contained, and equal times are refused; touching at either end is accepted; another car is accepted. |
| TC-08 | For every case of TC-07, the free-car list offers the car exactly when the save accepts it; unavailable cars are never offered. |
| TC-09 | Waiting, approved, and finished bookings hold the car; rejected and cancelled ones do not. |
| TC-10 | Two saves sent together for one car and time: one succeeds, the other answers 409, and one booking is stored. |
| TC-11 | A start before the current minute, an end not after the start, over 30 days, and over a year ahead each give their message. |
| TC-12 | "Pesan Ulang" (a new booking with the old values) is refused for a past time, an unavailable car, and a collision. |
| TC-13 | A member who sends another person as booker is refused; an admin may, but not for an inactive account. |
| TC-14 | Every pair of shown status and action from section 5 is allowed or answers 409, for booker and admin. |
| TC-15 | Rejecting, and cancelling someone else's booking, without a reason is refused; a booker cancels without one, and the earlier notes stay in the history. |
| TC-16 | Reopening is refused when the car was booked meanwhile, is unavailable, or the start has passed; otherwise the booking waits and holds again. |
| TC-17 | A waiting booking past its start is approved; past its end it shows "Kedaluwarsa" and every action is refused. |
| TC-18 | An approved booking shows "Selesai" from the exact instant of its end, in detail, lists, tabs, and calendar, and no table row changed. |
| TC-19 | Finishing early frees the rest at once: a booking from that minute on is accepted; finishing before the start or after the end is refused. |
| TC-20 | An admin moves an approved booking to a free car and time and it stays approved; a collision is refused; after the start only the end and details change. |
| TC-21 | A car made unavailable keeps its bookings; a waiting one cannot be approved until the car is available again. |
| TC-22 | Switching an account off cancels its waiting and not-started bookings with the "Sistem" line, leaves the running one, and frees the cars; other people's bookings are untouched. |
| TC-23 | An account with bookings cannot be deleted. |
| TC-24 | The calendar's answer for another person's booking has only the allowed fields, and no phone number when the name is empty. |
| TC-25 | The calendar leaves out rejected, cancelled, and expired bookings, and includes one that began before the range; over 62 days is refused. |
| TC-26 | The home figures match a known set of bookings, and change right after a write. |
| TC-27 | Each notification of section 12 reaches the right people once, never the actor, never an inactive admin; a person reads and marks only their own. |
| TC-28 | A booking from 23.00 on 31 March to 02.00 on 1 April (office zone) counts 1 hour in March and 2 in April, and as one booking in March. |
| TC-29 | The report leaves out waiting, rejected, cancelled, and not-started bookings, counts an early finish to `held_until`, and its totals equal the sums of the CSV. |
| TC-30 | A destination starting with `=` is plain text in the CSV; a member cannot fetch the CSV. |
| TC-31 | Browser check: book, approve, finish early, and book the freed time, with two accounts, at desktop width and at 360 px. |
| TC-32 | Browser check: on a device set to another time zone, form, detail, and calendar show the office's times. |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.

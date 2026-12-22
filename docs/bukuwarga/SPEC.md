# BukuWarga: requirements and design

Status: approved by the user on 2026-12-23.

BukuWarga is the administration book of one RT or RW: houses, dues, cash, reports, announcements, letters, and the night watch. It replaces the paper book, the spreadsheet, and the scattered WhatsApp messages of the officers, and lets residents check the cash and their own dues without asking. The idea follows Guyub (guyubmu.my.id, its landing page, screenshots, and public interface text read on 2026-12-22): behaviour only, never its code, text, templates, or images.

Companions: [`spec-interactive.html`](spec-interactive.html) (overview, screen mockups, and diagrams, in Indonesian) and [`prototypes/`](prototypes/index.html) (clickable screens, not made yet). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md) (not written yet).

## 1. Scope

The interface is in Indonesian (`locale: 'id-ID'`). In scope for v1:

- Houses and their residents, with paste import.
- Several kinds of dues per house, tariffs, exemptions, payments, arrears, receipts.
- One cash book, monthly report, month closing, change history.
- Billing by WhatsApp link, one message per house.
- A shared resident link without accounts, and a code per house for its own data.
- Transfer proof sent by a resident and approved by the treasurer.
- Announcements, events, RT cover letters (surat pengantar), night watch (ronda).
- Officer roles.

Out of scope unless the user asks:

- Several communities in one installation, subscriptions, plans, or quotas.
- A separate cash book per RT inside an RW. For an RW, the RT is only a label and a filter on a house.
- Accounts for residents.
- A payment gateway or QRIS. Money goes to the treasurer; the app records it.
- Sending WhatsApp messages automatically. The app opens WhatsApp with the text filled in.
- AI chat, a personal menu, posters, arisan, and storing scans of KTP or KK.

### Where we deliberately differ from the reference

- **Dues belong to a house**, not to a person.
- **Several kinds of dues**, each with its own tariff history and exemptions; the reference has one amount per community.
- **Several officers with roles**; the reference has one admin.
- **Money is never deleted.** A mistake is voided with a reason, and a closed month does not change.
- **Residents send proof of transfer** from the link.

### Reuse

- Starter: accounts, sessions, settings, backup, data tables, `PasteImport`, `CopyTsv`, `upload` routes, brand and logo.
- Approach and tests copied from other branches, never imported: receipts, voiding, numbering, and print pages (`school-payment`), private R2 uploads and transfer proof (`donations`), roles kept by a plugin (`school-payment`, `ruangtim`).
- One plugin, `src/features/bukuwarga/`. `notes` is disabled. The plugin serves `/` instead of `home`. No starter change is known to be needed.

## 2. Roles and access

The admin is the starter's `admin`. Every other officer is a starter `member` with one row in `bukuwarga_staff`. Access is decided in the Durable Object. A record the caller may not see answers 404; an officer who may see a record but not change it gets 403 "Anda tidak punya akses untuk tindakan ini.". A member without a role sees only "Akun Anda belum diberi peran.".

| Role | Sees | Changes |
|---|---|---|
| Admin | everything | everything, plus accounts, roles, settings, backup, resident link, reopening a month |
| Ketua | everything | houses, announcements, events, letters (approve and reject), ronda |
| Bendahara | everything except letters | dues, payments, proofs, cash, month closing, house codes |
| Sekretaris | everything except proofs | houses, announcements, events, letters (prepare, not approve), ronda |
| Pengawas | dues, cash, reports, history | nothing |
| Resident with the link | §9.1 | nothing |
| Resident with a house code | §9.2, own house only | sends proof and letter requests |

## 3. Data model

All tables start with `bukuwarga_`. Money is an integer number of rupiah. Dates are `YYYY-MM-DD` and months `YYYY-MM`, in the timezone setting (WIB by default).

- `staff`: `user_id` (unique), `role` (`ketua`, `bendahara`, `sekretaris`, `pengawas`).
- `houses`: `number` (unique, such as `A-12`), `rt` (label, may be empty), `head_name`, `phone` (normalized to `62...`, may be empty), `status` (`dihuni`, `kosong`), `code` (unique, 6 characters), `billed_at` (last time a billing message was opened), `archived_at`.
- `residents`: `house_id`, `name`, `relation`, `phone`. No NIK or KK number.
- `dues_types`: `name`, `kind` (`monthly`, `once`), `start_month`, `end_month` (may be empty), `due_date` (one-time only), `archived_at`.
- `dues_rates`: (`type_id`, `from_month`) unique, `amount`, `vacant_amount` (for `kosong` houses). One row for a one-time type.
- `exemptions`: `house_id`, `type_id`, `from_month`, `to_month` (may be empty), `amount` (0 is free), `reason`. No overlap for one house and type.
- `payments`: `number` (unique), `token` (receipt link), `house_id`, `date`, `method` (`tunai`, `transfer`), `total`, `note`, `proof_id`, `recorded_by`, `voided_at`, `voided_by`, `void_reason`.
- `payment_lines`: `payment_id`, `type_id`, `month` (empty for a one-time type), `amount` (> 0), `owed` (what the month cost when it was paid).
- `categories`: `name`, `direction` (`in`, `out`), `archived_at`. `Iuran` and `Saldo awal` are seeded and fixed.
- `entries`: `date`, `direction`, `category_id`, `amount` (> 0), `method`, `note`, `file_id`, `payment_id` (set when a payment made it), `recorded_by`, and the void columns.
- `closings`: `month` (unique), `balance`, `closed_by`, `closed_at`.
- `proofs`: `house_id`, `lines` (JSON: type, month, amount), `total`, `transfer_date`, `file_id`, `note`, `status` (`menunggu`, `disetujui`, `ditolak`), `reason`, `decided_by`.
- `files`: `key` (random), `purpose`, `content_type`, `size`. The bytes are in a private R2 bucket and are served only through a route that checks access.
- `announcements`: `title`, `body`, `published` (shown on the link), `created_by`.
- `events`: `title`, `date`, `time`, `place`, `person`, `repeat` (`none`, `weekly`, `monthly`), `until`.
- `letters`: `number` (given on approval), `house_id`, `resident_name`, `purpose`, `details`, `status` (`diajukan`, `disetujui`, `ditolak`), `reason`, `token`, `decided_by`.
- `ronda_groups`: `name`, `weekday`. `ronda_members`: `group_id`, `house_id`, `person_name`. `ronda_attendance`: (`date`, `member_id`) unique, `status` (`hadir`, `izin`, `alpa`), `note`.
- `link`: one row, `token`, `show_cash`.
- `house_sessions`: `token_hash`, `house_id`, `expires_at`. Short-lived, left out of backups. The same goes for `attempts`.
- `counters`: (`scope`, `period`), `last`.
- `audit`: `at`, `user_id`, `action`, `subject`, `before`, `after`.

## 4. Houses and residents

- List with search (number, name, phone) and filters (RT, status, archived). Create, edit, archive. A house with payments is archived, never deleted.
- Paste import from a spreadsheet: number, RT, head of the house, phone, status. The preview marks each bad row; nothing is saved until no bad row is left. `.xlsx` files are read in the browser and go through the same preview.
- A house gets its code when it is created. A new code replaces the old one and ends that house's sessions.
- A house's page shows its dues per month, payments, proofs, residents, and ronda group.

Messages: "Nomor rumah sudah dipakai.", "Nomor WhatsApp tidak valid.", "Rumah ini sudah diarsipkan.".

## 5. Dues

### 5.1 What a house owes

What a month costs is calculated, not stored, so no job creates bills:

1. No charge before `start_month`, after `end_month`, or for months after the house was archived.
2. An exemption covering the month sets the amount.
3. Otherwise the latest rate with `from_month` on or before the month applies; a `kosong` house pays `vacant_amount`.
4. A month that was paid in full stays settled at the amount paid, whatever changes later.

A new rate starts in the current month or later: "Tarif baru hanya bisa berlaku mulai bulan ini atau sesudahnya.". Changing a house between `dihuni` and `kosong` changes every month that is not settled; the form says so.

Month state: `Belum`, `Sebagian`, `Lunas`, `Bebas` (cost 0). Arrears are the unpaid parts of months up to the current one, plus one-time dues past their due date.

### 5.2 The dues grid

Houses by month, six months at a time on a wide screen and three on a phone, for one kind of dues. Tapping an unpaid cell records full payment, in cash, dated today, with "Urungkan" for a few seconds (it voids the payment). Tapping any other cell opens its details. Officers who cannot record payments see the same grid without actions.

### 5.3 Recording a payment

The treasurer picks a house, enters an amount, date, and method. The app fills the oldest unpaid months first; the treasurer may change the split. Money beyond the arrears goes to the following months of the chosen monthly dues (paid ahead).

Rules, checked in one `write(...)`:

- The lines add up to the total: "Rincian tidak sama dengan jumlah pembayaran.".
- No line is above what is left for its month: "Jumlah melebihi sisa tagihan {bulan}.".
- The date is not in the future or in a closed month: "Tanggal tidak boleh di masa depan.", "Bulan {bulan} sudah ditutup.".

The same write creates the payment and one income entry in the cash book. The number is `BW/{YYYY}/{MM}/{NNNN}` and restarts monthly.

### 5.4 Receipts and voiding

Each payment has a printable receipt with a public link `/kuitansi/:token`, and a button that opens the house's WhatsApp. Voiding needs a reason ("Alasan wajib diisi."), voids the cash entry too, keeps the number, and marks the receipt "DIBATALKAN". A payment in a closed month cannot be voided.

### 5.5 Billing

A list of houses in arrears, with the total and months. "Tagih via WA" opens WhatsApp with a polite message from a template in the settings (name, house, months, total, link). The app records when it was opened, shown as "Ditagih 3 hari lalu". A house without a phone number shows "Nomor WA belum diisi".

## 6. Cash and reports

- Entries: income and expense with category, amount, date, method, note, and an optional photo of the receipt. Entries made by a payment are changed only through that payment: "Catatan ini berasal dari pembayaran iuran.".
- The opening balance is one income entry in `Saldo awal`, asked for during setup.
- An entry is corrected by voiding it with a reason and making a new one.
- An expense may exceed the balance; the form warns "Saldo kas akan minus." and lets the treasurer continue.
- Monthly report: opening balance, income and expense per category, closing balance, houses paid out of houses charged. Output: WhatsApp text, print or PDF, XLSX. It never names houses in arrears.
- Closing a month stores its closing balance and locks every entry and payment dated in it. Months are closed in order, and the current month cannot be closed: "Tutup bulan {bulan} terlebih dahulu.", "Bulan berjalan belum bisa ditutup.". The admin may reopen the latest closed month, with a reason.
- History: every void, rate or exemption change, closing, reopening, role change, and proof or letter decision, with who, when, before, and after. It is read-only.

## 7. Transfer proof

1. A resident with the house code picks unpaid months, sees the destination account (setting), enters the transfer date, and attaches a photo.
2. The proof waits as `menunggu`. The treasurer sees the photo beside the lines.
3. Approving checks every line against the current state and records a normal payment with method `transfer`, in one write. If a month was paid meanwhile: "Tagihan sudah berubah. Periksa lagi rinciannya.". The treasurer may correct the split first.
4. Rejecting needs a reason, which the resident sees.

Limits: JPEG, PNG, or WebP up to 5 MB ("Berkas harus berupa foto JPG, PNG, atau WebP, maksimal 5 MB."), and three waiting proofs per house ("Masih ada 3 bukti yang menunggu diperiksa.").

## 8. Announcements, events, letters, ronda

### 8.1 Announcements

Pick a template or start empty, fill the fields, edit the text, then copy it or open WhatsApp. Our own templates: kerja bakti, rapat warga, pengingat iuran, laporan kas, kabar duka, keamanan, pemadaman, 17 Agustus. A greeting is chosen: Assalamu'alaikum, Salam sejahtera, or neutral. Saved announcements appear on the resident link while `published`.

### 8.2 Events

Title, date, time, place, person in charge; once, weekly, or monthly. The dashboard and the resident link show the next five.

### 8.3 Cover letters

1. A resident with the house code, or an officer, enters who the letter is for, its purpose, and details.
2. The ketua or the admin approves, which gives the number (format in the settings, restarts yearly), or rejects with a reason.
3. The approved letter is a print page with the letterhead, the ketua's name, and an optional signature image. The house can open it from its own page.

NIK is not stored: the printed letter leaves a line for it. An approved letter is not edited; a mistake needs a new letter. Message: "Surat ini sudah diputuskan.". At most three open requests per house: "Masih ada 3 pengajuan yang menunggu.".

### 8.4 Ronda

- Groups by weekday, with members from the houses. A house may be in several groups.
- "Ingatkan" opens WhatsApp for each member, or with one text for the group chat.
- Attendance per night: hadir, izin, alpa. Only for a night on the group's weekday and not in the future: "Kelompok ini tidak bertugas pada tanggal tersebut.".
- A recap per house for a period. No fines.

## 9. The resident link

### 9.1 With the link: `/w/:token`

Community name, monthly cash summary (when `show_cash` is on), next events, and published announcements. Never names, phone numbers, arrears, or files. The admin can replace the token; the old link then answers 404 "Tautan tidak ditemukan. Minta tautan terbaru kepada pengurus.".

### 9.2 With the house code

Entering the code opens a 24-hour session (HttpOnly cookie, hash in the database) for that house: dues per month, receipts, proofs, letters, ronda schedule. Another house's record answers 404.

Codes use 6 characters from an alphabet without 0, O, 1, I, and L. Ten wrong codes from one address in 15 minutes, or 100 on the link in total, answer 429 "Terlalu banyak percobaan. Coba lagi nanti."; a wrong code answers "Kode tidak cocok.".

The pages are `noindex`. The §9.1 content is cached in the Durable Object's memory and briefly in the Worker, so opening a link shared in a group does not scan the tables.

## 10. Dashboard and setup

- Dashboard: cash balance, this month's income and expense, dues paid this month, arrears total, waiting proofs and letters, next events, tonight's ronda. Each role sees the parts it may see.
- First run, for the admin: community name and type (RT or RW), opening balance and date, first kind of dues, houses by paste. Each step can be skipped and finished later.
- Settings: community name, address, ketua's name, timezone, letterhead, signature, letter number format, destination account, billing message.
- Designed for 500 houses. Every page works at 360 px.

## 11. Decisions

Confirmed by the user on 2026-12-23:

1. **One installation per community.**
2. **For RT and RW**, not for classes, clubs, or other communities.
3. **A `usecase/bukuwarga` branch**, named BukuWarga.
4. **Dues are charged per house.**
5. **One cash book per installation**; the RT is a label.
6. **Residents use a link and a house code**, no accounts.
7. **v1 includes** transfer proof, announcements and events, cover letters, and ronda.
8. **NIK is not stored**, not even for letters; the printed letter leaves a line for it.
9. **Ronda has no fines**, only a recap.
10. **A vacant house has its own tariff**, which may be 0.
11. **Every officer role may see who is in arrears**; residents never do.
12. **Roles** are admin, ketua, bendahara, sekretaris, and pengawas, with the rights in §2.
13. **Money is voided, never deleted**, and closed months are locked.
14. **An expense may make the balance negative**, with a warning.

## 12. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | Each role can do what §2 allows and gets 403 or 404 for the rest; a member without a role reads nothing. |
| TC-02 | Pasted houses with one bad row save nothing; the corrected list saves all rows with unique codes. |
| TC-03 | A duplicate house number and an invalid phone number are refused; `0812...` is stored as `62812...`. |
| TC-04 | The cost of a month follows start, end, exemption, rate history, and vacant tariff, in the order of §5.1. |
| TC-05 | A rate increase leaves settled months settled; a rate from a past month is refused. |
| TC-06 | A payment fills the oldest months first; the surplus pays later months. |
| TC-07 | A payment with a wrong sum, an amount above what is left, a future date, or a closed month changes nothing. |
| TC-08 | A payment and its cash entry appear together and are voided together; the receipt then shows "DIBATALKAN". |
| TC-09 | An entry made by a payment cannot be voided from the cash book. |
| TC-10 | A report's closing balance equals the next month's opening balance, and voided entries do not count. |
| TC-11 | Months close in order; a closed month refuses entries, payments, and voids; only the admin reopens the latest. |
| TC-12 | Approving a proof records one payment; approving twice, or after the month was paid, records nothing more. |
| TC-13 | A file of the wrong type or above 5 MB is refused; a fourth waiting proof is refused. |
| TC-14 | A proof photo opens for its house, the admin, the ketua, and the bendahara, and answers 404 to anyone else. |
| TC-15 | The resident link shows no name, phone number, or arrears, and hides cash when `show_cash` is off. |
| TC-16 | A house session reads only its own house; a new code ends it; it expires after 24 hours. |
| TC-17 | Wrong codes are limited as in §9.2; a replaced link answers 404. |
| TC-18 | A change to cash, events, or announcements shows on the next read of the Durable Object's cached link data. |
| TC-19 | Only the ketua or admin approves a letter; numbers do not repeat; a decided letter does not change; a fourth open request is refused. |
| TC-20 | Attendance on the wrong weekday or a future date is refused; one member has one status per night. |
| TC-21 | An unpublished announcement is not on the link; repeating events list the right next dates. |
| TC-22 | Every action listed under History in §6 writes one history row with before and after. |
| TC-23 | The billing list matches the arrears of §5.1 and its message holds the right months and total. |
| TC-24 | Browser: one tap in the grid records a payment and "Urungkan" voids it. |
| TC-25 | Browser: the receipt, report, and letter print on one A4 page or smaller; an `.xlsx` list imports. |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.

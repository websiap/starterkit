# BukuWarga: requirements and design

Status: approved by the user on 2026-12-23; revised the same day after a review the user agreed to.

BukuWarga is the administration book of one RT or RW: houses, dues, cash, reports, announcements, letters, and the night watch. It replaces the paper book, the spreadsheet, and the scattered WhatsApp messages of the officers, and lets residents check the cash and their own dues without asking. The idea follows Guyub (guyubmu.my.id, its landing page, screenshots, and public interface text read on 2026-12-22): behaviour only, never its code, text, templates, or images.

Companions: [`spec-interactive.html`](spec-interactive.html) (overview, screen mockups, and diagrams, in Indonesian) and [`prototypes/`](prototypes/index.html) (clickable screens, not made yet). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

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
| Ketua | everything except house codes | houses, announcements, events, letters (approve and reject), ronda |
| Bendahara | everything except letters | dues, payments, proofs, cash, month closing, house codes |
| Sekretaris | everything except proofs and house codes | houses, announcements, events, letters (prepare, not approve), ronda |
| Pengawas | dues, cash, reports, history (not proofs, letters, or house codes) | nothing |
| Resident with the link | §9.1 | nothing |
| Resident with a house code | §9.2, own house only | sends proof and letter requests |

A house code opens that house's proofs and letters, so only the admin and the bendahara see, send, or replace codes. (The bendahara could therefore open a house's letters with its code; this is accepted.) History (§6) shows each role only the rows of areas it may see.

An account that recorded money or a decision cannot be deleted, only disabled: those columns refer to `users` without `ON DELETE CASCADE`, and the starter then refuses the delete. The `staff` row itself goes with the account.

## 3. Data model

All tables start with `bukuwarga_`. Money is an integer number of rupiah. Dates are `YYYY-MM-DD` and months `YYYY-MM`, in the timezone setting (WIB by default).

- `staff`: `user_id` (unique), `role` (`ketua`, `bendahara`, `sekretaris`, `pengawas`).
- `houses`: `number` (unique, such as `A-12`), `rt` (label, may be empty), `head_name`, `phone` (normalized to `62...`, may be empty), `billed_from` (first month charged), `code` (unique, 6 characters), `billed_at` (last time a billing message was opened), `archived_at`.
- `house_statuses`: (`house_id`, `from_month`) unique, `status` (`dihuni`, `kosong`). The latest row on or before a month is the status in that month.
- `opening_arrears`: `house_id` (unique), `amount`, `note`. What the house owed before the app was used.
- `residents`: `house_id`, `name`, `relation`, `phone`. No NIK or KK number.
- `dues_types`: `name`, `kind` (`monthly`, `once`), `start_month`, `end_month` (may be empty), `due_date` (one-time only), `archived_at`.
- `dues_rates`: (`type_id`, `from_month`) unique, `amount`, `vacant_amount` (for `kosong` houses). One row for a one-time type.
- `exemptions`: `house_id`, `type_id`, `from_month`, `to_month` (may be empty), `amount` (0 is free), `reason`. No overlap for one house and type.
- `payments`: `number` (unique), `token` (receipt link), `house_id`, `date`, `method` (`tunai`, `transfer`), `total`, `note`, `proof_id`, `recorded_by`, `voided_at`, `voided_by`, `void_reason`.
- `payment_lines`: `payment_id`, `type_id` (empty for opening arrears), `month` (empty for opening arrears and a one-time type), `amount` (> 0), `owed` (what the month cost when it was paid).
- `categories`: `name`, `direction` (`in`, `out`), `archived_at`. `Iuran` and `Saldo awal` are seeded and fixed.
- `entries`: `date`, `direction`, `category_id`, `amount` (> 0), `method`, `note`, `file_id`, `payment_id` (set when a payment made it), `recorded_by`, and the void columns.
- `closings`: `month` (unique), `balance`, `houses_paid`, `houses_charged`, `closed_by`, `closed_at`.
- `proofs`: `house_id`, `lines` (JSON: type, month, amount), `total`, `transfer_date`, `file_id`, `note`, `status` (`menunggu`, `disetujui`, `ditolak`), `reason`, `decided_by`.
- `files`: `key` (random), `purpose`, `content_type`, `size`. The bytes are in a private R2 bucket and are served only through a route that checks access.
- `announcements`: `title`, `body`, `published` (shown on the link), `created_by`.
- `events`: `title`, `date`, `time`, `place`, `person`, `repeat` (`none`, `weekly`, `monthly`), `until`.
- `letters`: `number` (given on approval), `house_id`, `resident_name`, `purpose`, `details`, `status` (`diajukan`, `disetujui`, `ditolak`), `reason`, `decided_by`.
- `ronda_groups`: `name`, `weekday`. `ronda_members`: `group_id`, `house_id`, `person_name`. `ronda_attendance`: (`date`, `member_id`) unique, `status` (`hadir`, `izin`, `alpa`), `note`.
- `link`: one row, `token`, `show_cash`.
- `house_sessions`: `token_hash`, `house_id`, `expires_at`. Short-lived, left out of backups. The same goes for `attempts`.
- `counters`: (`scope`, `period`), `last`.
- `audit`: `at`, `user_id`, `area` (decides who may read it), `action`, `subject`, `before`, `after`.

## 4. Houses and residents

- List with search (number, name, phone) and filters (RT, status, archived). Create, edit, archive. A house with any history is archived, never deleted: "Rumah ini sudah punya riwayat. Arsipkan saja.". An archived house can be restored; it is then charged as if it had not been archived.
- Paste import from a spreadsheet: number, RT, head of the house, phone, status, and optionally the first month charged and the opening arrears (admin only). The preview marks each bad row; nothing is saved until no bad row is left. `.xlsx` files are read only in the browser (first sheet) and go through the same preview; the file is never uploaded, and the server checks the rows as it does pasted ones.
- `billed_from` is the current month unless the form says otherwise. A house that already paid ahead before the app was used gets the first month it has not paid. After creation only the admin and the bendahara change it.
- A change between `dihuni` and `kosong` counts from the current month; earlier months keep their status. To correct an earlier month, use an exemption.
- A house gets its code when it is created. "Kirim kode via WA" opens the house's WhatsApp with the resident link and the code. A new code replaces the old one and ends that house's sessions.
- A house's page shows its dues per month, payments, proofs, residents, and ronda group.

Messages: "Nomor rumah sudah dipakai.", "Nomor WhatsApp tidak valid.", "Rumah ini sudah diarsipkan.".

## 5. Dues

### 5.1 What a house owes

What a month costs is calculated, not stored, so no job creates bills:

1. A settled month stays settled at the amount paid, whatever changes later. A month is settled when its lines that are not voided add up to at least the `owed` of the latest of them.
2. No charge before `start_month` or the house's `billed_from`, after `end_month`, or for months after the house was archived.
3. An exemption covering the month sets the amount.
4. Otherwise the latest rate with `from_month` on or before the month applies; a house that was `kosong` in that month pays `vacant_amount`.

When the cost of a partly paid month falls to what was paid or below, the month is `Lunas`. The excess stays on that month: it is not moved or returned. To move it, void the payment and record it again.

A kind of dues starts in the current month or later, with its first rate: "Iuran baru hanya bisa dimulai bulan ini atau sesudahnya.". So does a new rate: "Tarif baru hanya bisa berlaku mulai bulan ini atau sesudahnya.".

What a house owed before the app was used is its opening arrears, one amount per house set by the admin or the bendahara. Paying it is a normal payment and enters the cash book as income. It cannot go below what was paid of it: "Tunggakan awal tidak boleh kurang dari yang sudah dibayar.".

Month state: `Belum`, `Sebagian`, `Lunas`, `Bebas` (cost 0). Arrears are the unpaid parts of months up to the current one, plus one-time dues past their due date and what is left of the opening arrears. An archived house keeps the arrears it had.

### 5.2 The dues grid

Houses by month, six months at a time on a wide screen and three on a phone, for one kind of dues. Tapping an unpaid cell records full payment, in cash, dated today, with "Urungkan" for a few seconds (it voids the payment). Tapping any other cell opens its details. Officers who cannot record payments see the same grid without actions.

### 5.3 Recording a payment

The treasurer picks a house, enters an amount, date, and method. The app fills the opening arrears first, then the oldest unpaid months (a one-time type counts by its due date); the treasurer may change the split. Money beyond the arrears goes to the following months of the chosen monthly dues (paid ahead), at most 12 months after the current one: "Bayar di muka paling jauh 12 bulan ke depan.".

Rules, checked in one `write(...)`:

- The lines add up to the total: "Rincian tidak sama dengan jumlah pembayaran.".
- No line is above what is left for its month: "Jumlah melebihi sisa tagihan {bulan}.".
- The date is not in the future and not locked (§6): "Tanggal tidak boleh di masa depan.", "Bulan {bulan} sudah ditutup.".

The same write creates the payment and one income entry in the cash book. The number is `BW/{YYYY}/{MM}/{NNNN}` and restarts monthly.

### 5.4 Receipts and voiding

Each payment has a printable receipt with a public link `/kuitansi/:token`, and a button that opens the house's WhatsApp. Voiding needs a reason ("Alasan wajib diisi."), voids the cash entry too, keeps the number, and marks the receipt "DIBATALKAN". A payment with a locked date cannot be voided.

### 5.5 Billing

A list of houses in arrears, with the total and months. "Tagih via WA" opens WhatsApp with a polite message from a template in the settings (name, house, months, total, link). The app records when it was opened, shown as "Ditagih 3 hari lalu". A house without a phone number shows "Nomor WA belum diisi".

## 6. Cash and reports

- Entries: income and expense with category, amount, date, method, note, and an optional photo of the receipt. Entries made by a payment are changed only through that payment: "Catatan ini berasal dari pembayaran iuran.".
- The opening balance is one income entry in `Saldo awal`, asked for during setup. Its date starts the cash book: nothing is dated before it ("Tanggal tidak boleh sebelum saldo awal."), and it cannot be dated after an existing entry ("Sudah ada catatan sebelum tanggal saldo awal.").
- An entry is corrected by voiding it with a reason and making a new one.
- An expense may exceed the balance; the form warns "Saldo kas akan minus." and lets the treasurer continue.
- Monthly report: opening balance, income and expense per category, closing balance, houses paid out of houses charged (houses whose monthly dues for that month are all settled, out of houses with a cost above 0). For a closed month these counts are the ones stored at closing, so a late payment does not change a report already shared. Output: WhatsApp text, print or PDF, XLSX. It never names houses in arrears.
- Closing a month stores its closing balance and counts, and locks every date up to the end of that month, for new entries and payments and for voids. Months are closed in order, beginning with the month of the opening balance (or of the first entry when there is none), and the current month cannot be closed: "Tutup bulan {bulan} terlebih dahulu.", "Bulan berjalan belum bisa ditutup.". The admin may reopen the latest closed month, with a reason.
- History: every void, rate or exemption change, change of a house's status, `billed_from`, or opening arrears, archiving, closing, reopening, role change, replaced house code or resident link (never the code or token itself), and proof or letter decision, with who, when, before, and after. It is read-only.

## 7. Transfer proof

1. A resident with the house code picks unpaid months, sees the destination account (setting), enters the transfer date, and attaches a photo.
2. The proof waits as `menunggu`. The treasurer sees the photo beside the lines.
3. Approving checks every line against the current state and records a normal payment with method `transfer`, in one write. If a month was paid meanwhile: "Tagihan sudah berubah. Periksa lagi rinciannya.". The treasurer may correct the split first. The payment is dated on the transfer date, or on the day of approval when the transfer date is locked (§6); the receipt shows the transfer date either way. A transfer date in the future is refused.
4. Rejecting needs a reason, which the resident sees.

Limits: JPEG, PNG, or WebP up to 5 MB ("Berkas harus berupa foto JPG, PNG, atau WebP, maksimal 5 MB."), and three waiting proofs per house ("Masih ada 3 bukti yang menunggu diperiksa.").

## 8. Announcements, events, letters, ronda

### 8.1 Announcements

Pick a template or start empty, fill the fields, edit the text, then copy it or open WhatsApp. Our own templates: kerja bakti, rapat warga, pengingat iuran, laporan kas, kabar duka, keamanan, pemadaman, 17 Agustus. A greeting is chosen: Assalamu'alaikum, Salam sejahtera, or neutral. Saved announcements appear on the resident link while `published`.

### 8.2 Events

Title, date, time, place, person in charge; once, weekly, or monthly. A monthly event on a day the month does not have falls on its last day. The dashboard and the resident link show the next five.

### 8.3 Cover letters

1. A resident with the house code, or an officer, enters who the letter is for, its purpose, and details.
2. The ketua or the admin approves, which gives the number (format in the settings, restarts yearly), or rejects with a reason.
3. The approved letter is a print page with the letterhead, the ketua's name, and an optional signature image. The house can open it from its own page (§9.2); a letter has no public link.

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

The pages are `noindex`. The §9.1 content is cached in the Durable Object's memory and briefly in the Worker, so opening a link shared in a group does not scan the tables. The cached content belongs to one local date, so the next events and the month's cash also change at midnight. The Worker keeps it for at most 60 seconds: other Worker instances may show old content, or a replaced link, for that long.

## 10. Dashboard and setup

- Dashboard: cash balance, this month's income and expense, dues paid this month, arrears total, waiting proofs and letters, next events, tonight's ronda. Each role sees the parts it may see.
- First run, for the admin: community name and type (RT or RW), opening balance and date, first kind of dues, houses by paste, with opening arrears. Each step can be skipped and finished later.
- Settings: community name, address, ketua's name, timezone, letterhead, signature, letter number format, destination account, billing message.
- Public sign-up is off and hidden in the settings; the admin makes the officers' accounts.
- Designed for 500 houses with three years of payments. The arrears behind the dashboard, grid, and billing list are kept in the Durable Object's memory for the current date and cleared by a write that changes them, so opening a page again does not scan the payments. Every page works at 360 px.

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

Added on 2026-12-23 after the review the user agreed to:

15. **Arrears from before the app** are one opening amount per house (§5.1).
16. **Each house has a first month charged** (§4).
17. **A vacant or occupied status counts from the current month**, never backwards. Changed on 2026-12-23 from changing every unsettled month.
18. **A closed month locks every earlier date too** (§6).
19. **A proof whose transfer date is locked** is recorded on the day of approval (§7).
20. **Only the admin and the bendahara see house codes**, sent with "Kirim kode via WA"; history is filtered by role. This narrows decision 12.
21. **A letter has no public link.**

Confirmed by the user on 2026-12-23:

22. **The excess on a month whose cost fell** stays on that month (§5.1).
23. **A closed month's "houses paid" count** is frozen at closing (§6).
24. **Paying ahead** is limited to 12 months (§5.3).
25. **A monthly event on the 31st** falls on the last day of a shorter month (§8.2).
26. **Public sign-up is hidden** in the settings (§10).

## 12. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | Each role can do what §2 allows and gets 403 or 404 for the rest; a member without a role reads nothing; history leaves out areas the role may not see. |
| TC-02 | Pasted houses with one bad row save nothing; the corrected list saves all rows with unique codes. |
| TC-03 | A duplicate house number and an invalid phone number are refused; `0812...` is stored as `62812...`. |
| TC-04 | The cost of a month follows settled, start, `billed_from`, end, archive, exemption, rate history, and vacant tariff, in the order of §5.1. |
| TC-05 | A rate increase leaves settled months settled; a rate or a kind of dues from a past month is refused. |
| TC-06 | A payment fills the opening arrears, then the oldest months; the surplus pays later months, up to 12 ahead. |
| TC-07 | A payment with a wrong sum, an amount above what is left, a future date, a locked date, or a date before the opening balance changes nothing. |
| TC-08 | A payment and its cash entry appear together and are voided together; the receipt then shows "DIBATALKAN". |
| TC-09 | An entry made by a payment cannot be voided from the cash book. |
| TC-10 | A report's closing balance equals the next month's opening balance, and voided entries do not count; a late payment does not change a closed month's counts. |
| TC-11 | Months close in order; entries, payments, and voids are refused for every date up to the last closed month; only the admin reopens the latest. |
| TC-12 | Approving a proof records one payment; approving twice, or after the month was paid, records nothing more; a locked transfer date gives a payment dated on approval. |
| TC-13 | A file of the wrong type or above 5 MB is refused; a fourth waiting proof is refused. |
| TC-14 | A proof photo opens for its house, the admin, the ketua, and the bendahara, and answers 404 to anyone else. |
| TC-15 | The resident link shows no name, phone number, or arrears, and hides cash when `show_cash` is off. |
| TC-16 | A house session reads only its own house; a new code ends it; it expires after 24 hours. |
| TC-17 | Wrong codes are limited as in §9.2; a replaced link answers 404 from the Durable Object at once. |
| TC-18 | A change to cash, events, or announcements shows on the next read of the Durable Object's cached link data, and so does a new date without any write. |
| TC-19 | Only the ketua or admin approves a letter; numbers do not repeat; a decided letter does not change; a fourth open request is refused. |
| TC-20 | Attendance on the wrong weekday or a future date is refused; one member has one status per night. |
| TC-21 | An unpublished announcement is not on the link; repeating events list the right next dates, also from the 31st. |
| TC-22 | Every action listed under History in §6 writes one history row with before and after. |
| TC-23 | The billing list matches the arrears of §5.1 and its message holds the right months and total. |
| TC-24 | Browser: one tap in the grid records a payment and "Urungkan" voids it. |
| TC-25 | Browser: the receipt, report, and letter print on one A4 page or smaller; an `.xlsx` list imports. |
| TC-26 | Opening arrears count in the arrears, are paid into the cash book, and cannot go below what was paid. |
| TC-27 | A status change leaves earlier months as they were; a partly paid month whose cost falls to the amount paid is `Lunas`. |
| TC-28 | A new house owes nothing before `billed_from`. |
| TC-29 | Only the admin and the bendahara receive a house's code in any answer. |
| TC-30 | With 500 houses and 36 months of payments, arrears read again without a write do not read the payment tables; after a payment they are right. |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.

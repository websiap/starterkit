# GelarEvent: spec

Branch `usecase/event`, Worker name `acara`. The app is called **GelarEvent** (user decision 2026-12-26; "Acara"
before); "acara" stays the word for an event, and the technical names stay `acara`/`event`. An event ticketing app for one organizer (a community, a training
provider, a venue), built on the starter as one plugin, `src/features/event/`. Each organizer runs its own Worker
(installed through Websiap).

**Both the buyer's and the organizer's flows follow Hi.Events** (github.com/HiEventsDev/Hi.Events, studied at
`develop`, November 2026): the organizer dashboard, the event workspace and its navigation, the setup checklist and
publish check, the ticket drawer, the order and attendee drawers, the recurring schedule, the four-step checkout, the
order page, and the check-in app. **The visual design, copy, and code are our own.**

## Licence boundary

Hi.Events is AGPL v3 with a mandatory "Powered by Hi.Events" attribution; `backend/ee/` and `frontend/src/ee/` are
under a proprietary Enterprise licence. Therefore:

- Copy no code, markup, styles, copy text, icons, or screenshots from Hi.Events. Reimplement behaviour from this spec.
- Do not read or imitate anything under `ee/` (reserved seating, box office, SSO, licensing).
- Never use the name or branding "Hi.Events".

## Decisions

| Topic | Decision |
|---|---|
| Tenancy | One organizer per Worker. No accounts, multiple organizers, subscriptions, or platform fees. |
| Payments | Duitku (pattern of `usecase/infaqlink`: QRIS/POP, signed callback, amount check, status check). Free orders skip payment. Optional per event: **transfer manual** (Hi.Events' offline payment): instructions, a hold period, "Saya sudah bayar", the organizer marks it paid. |
| Email | Optional, over the organizer's own SMTP server (the starter's `mail` plugin). Order emails to the buyer, and one kind to the organizer: a refund request (see "Email"). Without SMTP the buyer keeps the private order link; the UI offers copy, WhatsApp share, and lookup either way. |
| Recurring events | Yes, from the first migration. Every event has dates (`event_dates`); a one-off event has exactly one and its UI hides the schedule. |
| Scale | Community: up to a few thousand attendees per event. Not built for flash sales of large concerts. |
| Currency, language, time zone | IDR only (integer rupiah). Indonesian UI. Each event has a time zone (`Asia/Jakarta`, `Asia/Makassar`, `Asia/Jayapura`), default `Asia/Jakarta`. |

## Roles

`roleLabels` in `src/project/config.ts`:

- `admin` → **Pengelola**: everything, including settings, payments, and accounts.
- `member` → **Petugas**: sees events, orders, and attendees (read-only, Hi.Events' "View only" banner); checks
  attendees in. Write routes for setup and money sit under `/api/admin/` so the starter refuses members.

Only a Pengelola makes accounts. Nobody joins the team by signing up, by password or through Google: the starter's
"Pendaftaran publik" is hidden and always closed. In the login mode Google-only a Pengelola adds a Petugas by their Google
email on Pengguna (Gmail, or an address of a Google Workspace organization), and the first Google login opens the account.

## Organizer UX

### Shared patterns

Use the shared pieces in `src/ui/` (PageHeader, EmptyState, DataTable, RowActions, ConfirmDialog, FormSheet,
StatCard, tabs, and the shadcn components). A missing piece other projects could use is added to `src/ui/` on `main`
first; one that only fits events lives in the plugin under `src/features/event/app/` (Tailwind scans `app/` and
`admin/` only).

- **Page head**: title, one sentence saying what the page is for, primary action on the right.
- **Toolbar** above every list: search ("Cari nama, email, atau no. pesanan…"), **Filter** button opening a dialog
  (shows "Filter (2)" when active, with Reset/Terapkan), **Ekspor** (CSV), result count.
- **Rows** end with an actions menu (`…`): common actions first, then a **Zona bahaya** group (hapus, batalkan) that
  asks for confirmation. A record with orders cannot be deleted; the message suggests hiding or cancelling instead.
- **Create/edit**: small records in a dialog (promo code, check-in list, category, kuota bersama, tax/fee, location);
  rich records in a right **sheet** (ticket, question, order, attendee, schedule rule). Every form guards
  unsaved changes ("Buang perubahan?" Buang / Lanjut mengedit), also on Back, a link, and closing the tab; typing and
  restoring the old text is no change. Saving one section of Pengaturan acara keeps the input of the others. Petugas open
  the same records read-only: disabled fields, no save button, "Hanya lihat: perubahan dilakukan oleh Pengelola."
- **Empty states** explain the feature in one sentence and offer its first action.
- **Feedback**: toasts for success and failure; relative times ("Penjualan berakhir 2 hari lagi").
- **Status badges** with one fixed color per status everywhere (Draf, Aktif, Berakhir, Arsip; Dijual, Terjadwal,
  Habis, Tersembunyi, Khusus promo; order and attendee statuses).

### Navigation

`areas: 'combined'`; `home` and `notes` are disabled; the plugin serves `/`, `/app`, and `/admin`.

Main sidebar (plugin `nav`), mirroring Hi.Events' organizer level:

| Entry | Path | Content |
|---|---|---|
| Dasbor | `/app` | Organizer dashboard |
| Acara | `/app/acara` | Event list |
| Lokasi | `/app/lokasi` | Saved venues |
| Laporan | `/app/laporan` | Reports across events |
| Pengaturan | `/admin/acara-pengaturan` | Organizer profile, Duitku, defaults (admins) |
| Pengguna, Pengaturan umum, Backup | starter | |

Top-bar `header` component: **Lihat halaman publik** and **Bagikan** (copy link, WhatsApp).

### Organizer dashboard (`/app`)

- Period selector: Hari ini, 7 hari, 30 hari, 90 hari, Tahun ini; each KPI shows the change against the previous
  period ("Tidak berubah", "+12%").
- KPIs: Penjualan kotor, Pesanan, Peserta, Tiket terjual, Pajak, Biaya.
- **Acara mendatang** (next dates, sold/capacity, link to the event) and **Pesanan terbaru** ("Lihat semua →").
- **Perlu refund: N pesanan** above the KPIs: the events with orders that wait for a refund, each with its number, the money
  still to return, and a link to its orders with status Perlu refund. Pengelola only, hidden when there are none.
- First run (no events): a welcome card with **Buat acara** and a short checklist (profil penyelenggara, Duitku).

### Event list (`/app/acara`)

Tabs **Mendatang / Berakhir / Arsip**, search by name, **Buat acara**. Each card: cover, title, date or "Berulang ·
N jadwal", location type (Offline, Online), status badge, "X dari Y tersedia", peserta, pendapatan; menu: Kelola,
Lihat halaman, Duplikat, Arsipkan / Pulihkan (restored as Draf).

### Create event dialog

1. **Nama acara** ("Beri nama acaramu"), optional **+ Deskripsi** and **+ Kategori** chips.
2. **Kapan**: start date and time, **+ Waktu selesai**, time zone; a **Ulangi** switch: off = one date,
   on = "Jadwal diatur setelah acara dibuat".
3. Footer note: "Selanjutnya, tambahkan tiket dan atur halaman acara." **Buat acara** creates a Draf and opens its
   dashboard.

### Event workspace (`/app/acara/:id/...`)

Every page shows the **event header**: back link "Dasbor penyelenggara", title, date (or next date), a status
control (**Draf – klik untuk publikasi** / **Aktif – klik untuk sembunyikan**), **Pratinjau**, **Bagikan**. A
Petugas sees a "Hanya lihat" note. Second-level navigation, a vertical list on wide screens and a select on phones,
rendered by a shared `EventWorkspace` component (not the area `layout`), grouped like Hi.Events:

| Group | Page | Path |
|---|---|---|
| Ringkasan | Dasbor | `/app/acara/:id` |
| | Laporan | `/app/acara/:id/laporan` |
| Persiapan & tampilan | Jadwal (recurring only) | `/app/acara/:id/jadwal`, `/app/acara/:id/jadwal/:dateId` |
| | Pengaturan acara | `/app/acara/:id/pengaturan` |
| | Desain halaman | `/app/acara/:id/desain` |
| | Pertanyaan pendaftaran | `/app/acara/:id/pertanyaan` |
| Tiket & penjualan | Tiket & produk | `/app/acara/:id/tiket` |
| | Pesanan (badge: count) | `/app/acara/:id/pesanan` |
| | Kode promo | `/app/acara/:id/promo` |
| Tamu | Peserta (badge: count) | `/app/acara/:id/peserta` |
| | Daftar check-in | `/app/acara/:id/checkin` |
| | Kuota bersama | `/app/acara/:id/kuota` |

Later phases add Lineup & jadwal acara, Daftar tunggu, Afiliasi, Widget, Webhook (PLAN.md).

### Event dashboard

- **Setup checklist** "Siapkan acaramu" with "N dari M langkah selesai", dismissible once complete: Tambah tiket
  ("N jenis tiket"), Atur jadwal (recurring), Lengkapi detail (description and venue/link), Atur halaman (cover),
  Siapkan pembayaran (when a paid ticket exists and neither Duitku nor transfer manual is ready), **Publikasikan**.
- **Perlu refund: N pesanan**: the paid orders that wait for a refund (`needs_refund`, whatever the reason), the money still
  to return, and a link to them. Only for who may record a refund (Pengelola); hidden when there are none. An archived event
  counts too. One request for all events (`GET /api/admin/refund`), shared with the organizer dashboard: it reads two rows
  per waiting order through the index on status, never the other orders, and keeps the answer in memory until the next
  write (at most 5 minutes, for payments the alarm finds).
- Status line: "Mulai 3 hari lagi", "Sedang berlangsung", "Baru selesai", "Sudah selesai".
- Recurring: **Jadwal berikutnya** card (date, sold/capacity, Buka check-in, Buka jadwal) and upcoming dates.
- KPIs with a period selector (Seluruh acara, 7/30/90 hari pertama, 7/30 hari terakhir): Penjualan kotor, Pesanan
  selesai, Peserta, Tiket terjual, Refund; a sales chart by day; **Aktivitas terbaru** (latest orders).

### Publishing

**Publikasikan** opens a check dialog ("Siap tayang?"): it lists blocking issues with a fix button each (no tickets,
recurring event without dates, paid tickets without a payment method) and offers **Publikasikan saja**. Success
opens a celebration dialog ("Acaramu sudah tayang!") with the public link (Salin), Bagikan (WhatsApp), and Lihat
halaman. Unpublishing asks for confirmation.

### Tiket & produk

- Page: products grouped by **category** sections (rename, hide, move up/down, delete; the last category cannot be
  deleted); **Buat kategori**, **Buat tiket/produk**; search; **Ekspor pembelian**.
- Row: name, type icon (tiket/produk), price ("Gratis", "Donasi", "Rp50.000", tiers "Mulai Rp…"), status badge
  (Dijual, Terjadwal "mulai dijual 2 hari lagi", Berakhir, Habis, Dijeda, Tersembunyi, Khusus promo), sold/remaining
  progress ("12 terjual · 38 sisa", "per tanggal"), "Pajak & biaya" hint, highlight marker; drag or move to reorder.
  Menu: Ubah, Duplikat, Lihat pembelian, Zona bahaya → Hapus.
- **Ticket sheet** (Hi.Events' drawer): top: Nama (only required field, "Selain nama, semuanya punya nilai bawaan"),
  Jenis (Tiket: menerbitkan peserta / Produk: merch, parkir), Kategori, Jenis harga (Berbayar, Gratis, Donasi,
  Bertingkat) with price or tiers ("Rilis tingkat berurutan"). Below, **summary rows** that expand on tap, each showing
  its current value: Deskripsi, Jumlah tersedia (total or per date), Batas per pesanan, Periode penjualan (with hide
  before start / after end), Di halaman acara (tampilkan sisa kuota, sembunyikan saat habis, ciutkan, sorot + pesan
  sorotan), Akses (tersembunyi, hanya dengan kode promo), Pajak & biaya. A **live preview** shows the ticket as the
  buyer sees it.
- **Pembelian** dialog per ticket: filter by date and status, search, list of buyers with quantity, export.

### Jadwal (recurring)

- Tabs **Daftar / Kalender**. The list groups dates by month with "Hari ini", "Besok"; each row: date and time,
  label, status, "terjual · sisa", menu (Dasbor tanggal, Pesanan, Peserta, Check-in, Bagikan, Ubah, Duplikat,
  Batalkan / Buka lagi untuk penjualan, Hapus when it has no orders).
- Selection checkboxes ("Pilih semua di Maret") and **Ubah massal**: change capacity, shift times, change duration,
  cancel; it shows how many orders and attendees are affected before applying (see "Moving or cancelling a date").
- **Tambah tanggal** (one date) and **Atur jadwal** (the rule sheet: Ulangi setiap N hari/minggu/bulan, days of week,
  monthly by date or by "Jumat terakhir", one or more times per day with label and duration, Mulai dari, Berakhir
  pada tanggal / setelah N jadwal, tanggal dikecualikan, kapasitas bawaan; a sentence summary "Setiap 2 minggu pada
  Senin dan Kamis, mulai 1 Des, 12 jadwal"; "Tanggal yang sudah diubah manual tetap dipertahankan").
- **Date page** (`/jadwal/:dateId`): the date's own KPIs, its orders and attendees, and **ticket availability for this
  date** (show/hide each ticket, price override, quantity override; at least one ticket must stay available).
  Changing its time or cancelling it follows "Moving or cancelling a date".

### Pesanan

- Toolbar plus filters: status, tanggal (recurring), tiket, refund. Table: Pelanggan (name, email with copy), Pesanan
  (code, item count, time), Jumlah (popover breakdown: subtotal, diskon, pajak, biaya), Status badge (Direservasi
  "sampai 14:05", Menunggu pembayaran, Menunggu transfer, "Pembayaran dilaporkan", Selesai, Dibatalkan, Kedaluwarsa,
  Perlu refund, Refund sebagian/penuh), Sumber (Online, Manual).
- **Order sheet**: summary (code, date and event date, status, payment method and reference, promo), items, attendees
  (open each), answers, internal **Catatan** (not shown to the buyer), timeline (created, paid, edited, cancelled,
  refunded, by whom). Actions: **Tandai lunas** (transfer/manual), **Batalkan** ("Juga catat refund"; releases
  tickets), **Catat refund** (penuh/sebagian, amount; recorded only, money is returned outside the app), **Ubah data
  pemesan**, **Salin link pesanan**, **Kirim via WhatsApp**.
- **Tambah massal** (Pesanan and Peserta, Pengelola): paste up to 200 people (one name per line, or spreadsheet cells
  with name, email, WhatsApp) and give each one ticket of one type. **Satu rombongan**: one order by one buyer, a named
  ticket per person. **Masing-masing sendiri**: one order and link per person. The list shows bad rows, repeated names,
  names that already have a ticket on the date, the total, and a quota problem before saving; everyone is added or no
  one. Emails only when switched on. Afterwards: print the group's tickets, or copy names with links.
- **Buat pesanan manual** (also from Peserta: "Tambah peserta"): date, tickets and quantities, contact, paid by
  cash/transfer, unpaid, or free; when a date or ticket is full: "Tambahkan tetap (lewati kuota)", recorded in the
  timeline.

### Peserta

- Filters: status, tiket, tanggal, check-in. Table: Peserta (name, email), Pesanan & tiket, Status, Check-in.
- **Attendee sheet**: data, ticket type (change), internal notes, answers, check-in history, open ticket, cancel.

### Pertanyaan pendaftaran

- Two columns: **Ditanyakan sekali per pesanan** and **Ditanyakan untuk tiap peserta** (attendee questions can differ
  by ticket). A setting at the top: collect data per attendee or "pakai data pemesan untuk semua peserta" (faster
  checkout, every ticket in the buyer's name). Built-in fields shown locked ("Nama dan email selalu dikumpulkan").
- Rows: question, type, Wajib, tickets it applies to, "Disembunyikan di checkout" (only staff fill it); reorder;
  menu Ubah, Duplikat, Hapus.
- **Question sheet**: question, description, answer type, options (Enter for the next, paste a list), required, who
  answers, which tickets, **follow-up** (show only when an earlier answer is one of …), **eligibility** (answers that
  block registration, with the message shown), hide at checkout; preview.
- **Pratinjau checkout** for a chosen ticket.

### Kode promo, kuota bersama, pajak & biaya

- Promo table: Kode (click to copy), Diskon, Berlaku untuk, Dipakai / batas, Kedaluwarsa; menu Salin URL (`?promo=`),
  Ubah, Hapus. Dialog: Kode (+ Buat acak), Jenis diskon (Tanpa diskon = membuka tiket tersembunyi, Persen, Nominal),
  diterapkan per tiket or sekali per pesanan, tiket, batas pemakaian, kedaluwarsa.
- Kuota bersama: name, capacity, tickets, Aktif (stops sales) / Nonaktif (only tracks).
- Pajak & biaya (organizer settings): name, Pajak/Biaya, persen or nominal with an example ("Pada tiket Rp100.000,
  menambah Rp11.000"), "Tambahkan otomatis ke tiket baru".

### Daftar check-in

- Cards: name, tickets ("1 tiket" / "Semua tiket"), date, status (Aktif, Belum aktif, Kedaluwarsa), progress; menu
  **Buka check-in**, **Salin link check-in**, Ubah, Hapus. Every event starts with one list for all tickets.
- Dialog: name, description for staff, tickets (all / pick), date (all / one), opens at, closes at, what staff
  without an account may see (order details, answers, notes).
- **Check-in app** (`/checkin/:code`, also opened by signed-in staff), phone-first, three tabs:
  - **Pindai**: camera (choose camera, flash, sound on/off) or **USB scanner** mode; a full-screen result after each
    scan: Berhasil masuk (green), Sudah masuk "5 menit lalu", Tidak bisa masuk (other date, other list, cancelled,
    unpaid unless the event lets unpaid orders in); "Ketuk untuk lanjut memindai".
  - **Cari**: name, order code, ticket code, email; check in / check out by hand; attendee details.
  - **Statistik**: progress "120 / 300", per ticket type, throughput per minute, recent check-ins; date filter for
    recurring events.
  - Counts update live across devices (WebSocket); an offline banner when the connection drops.

### Pengaturan acara

One page with section navigation (anchors), each section saved on its own:

- **Detail acara**: title, description (rich text), category, cover.
- **Lokasi**: offline (pick a saved location or type one) / online (link and instructions shown after payment).
- **Jenis acara**: sekali / berulang (switching to berulang keeps the date as the first date).
- **Checkout**: batas waktu pesanan (minutes, default 15), data peserta (per pesanan / per tiket), allow copying
  the buyer's data to all attendees, pesan sebelum checkout, pesan setelah checkout.
- **Pembayaran**: Duitku on/off (needs organizer settings), transfer manual on/off with instructions, "pakai kode
  pesanan sebagai berita transfer", hold period (hours, never past the start), "Saya sudah bayar" button, allow
  unpaid orders to check in.
- **Tampilan harga**: harga termasuk pajak & biaya / ditampilkan terpisah.
- **SEO**: title, description, allow indexing.
- **Zona bahaya**: batalkan or buka lagi (one-off event, see "Cancelling a date or a one-off event"), arsipkan, hapus (only
  without orders).

### Desain halaman

A simple editor, not Hi.Events' full designer: cover, accent color, layout (Klasik: tickets beside the content on
large screens; Fokus: one centered column), section order and visibility (Deskripsi, Lokasi, FAQ, Galeri), FAQ items,
gallery images; **Desktop / Ponsel** preview; "Perubahan belum disimpan" guard.

### Desain tiket

Per event, a form with a live preview of the real ticket (Desktop / Ponsel) and **Pratinjau cetak** (the sample ticket
in its own tab, unsaved changes included). It applies to tickets already issued too.

- **Logo**: the organizer's by default, replaced by the event's own upload (saved at once), or not shown.
- **Warna aksen**: the ticket's own, else the event page's, else the organizer's.
- **Tanggal acara**: start to end (default), start only, or not shown (the date's label goes with it).
- **Catatan**: plain text, up to 500 characters, line breaks kept. Sent to the buyer only once tickets are issued.

The QR code is always black on white and cannot be hidden. The ticket is wide (QR beside the details) on large screens
and A4, one column on a phone. An unpaid ticket keeps its QR with "BELUM LUNAS": the event may let unpaid orders in.

### Laporan

Event: Penjualan per tiket, Penjualan harian (with tax and fee), Kode promo, Ringkasan per tanggal (sales,
attendance, check-in). Organizer: Ringkasan pendapatan, Performa acara, Pajak, Check-in. Each report: period filter,
table, CSV.

### Pengaturan penyelenggara and Lokasi

- Pengaturan (admins): Profil (name, logo, about, contact, socials, website), Halaman penyelenggara (cover, accent,
  show past events), Pembayaran (Duitku merchant code, write-only API key, sandbox/production, **Uji koneksi**;
  default transfer instructions), Pajak & biaya, Default (time zone, order timeout).
- Lokasi: reusable venues (name, address, maps link), search, used by events.

## Domain

### Events

`events`: `id`, `slug` (unique, from the title), `title`, `description` (sanitized rich text), `category`, `kind`
(`single` | `recurring`), `status` (`draft` | `live` | `archived`), `timezone`, `location_type` (`venue` | `online`),
`location_id` or venue fields, `online_url`, `online_note`, `cover_key` (R2), `design` (JSON: accent, layout,
sections, FAQ, gallery, and the ticket design under `ticket`), `recurrence` (JSON, below), `settings` (JSON: order timeout, attendee data mode, copy to all,
messages, payment methods, hold hours, unpaid check-in, price display, SEO), timestamps. **Duplikat** copies tickets,
categories, questions, promo codes, check-in lists, and design, as Draf, without the dates of a recurring event.

### Dates (occurrences)

`event_dates`: `id`, `event_id`, `starts_at`, `ends_at` (UTC), `label`, `capacity` (nullable), `status` (`active` |
`cancelled`), `customized`, `generated`, `rule_starts_at` (the start the rule gave it, kept when it is moved).

- **Recurrence rule** (JSON on the event): `frequency` (`daily` | `weekly` | `monthly`), `interval`;
  `days_of_week`; `monthly_pattern` = `by_day_of_month` (`days_of_month`) or `by_week_position` (`week_position`
  1..4 or -1 with `day_of_week`); `times` (`{ time, duration_minutes, label? }[]`); `range` (`start` plus `until` or
  `count`); `excluded_dates`; `default_capacity`.
- Generation is a pure function (`recurrence.ts`, unit-tested), capped at 400 dates per rule. Regenerating keeps
  `customized` dates and dates with orders, adds new dates, and removes the remaining generated dates the rule no
  longer produces. A start the rule gave to a date that was moved since (`rule_starts_at`) is not added again.
- `date_changes`: one row per move or cancellation of a date that has orders (see "Moving or cancelling a date").
- `change_contacts(change_id, order_id, actor, created_at)`: the buyers the organizer has told another way.
- `date_ticket_settings(date_id, ticket_type_id, hidden, price, quantity)`: per-date visibility and overrides.

### Tickets

`ticket_categories`: name, description, hidden, sort. `ticket_types`: `event_id`, `category_id`, `name`,
`description`, `kind` (`ticket` | `product`), `price_type` (`paid` | `free` | `donation` | `tiered`), `price`,
`min_donation`, `quantity` (null = unlimited), `quantity_scope` (`per_date` | `total`), `min_per_order`,
`max_per_order`, `sale_starts_at`, `sale_ends_at`, `hide_before_sale`, `hide_after_sale`, `hide_when_sold_out`,
`show_remaining`, `collapsed`, `highlighted`, `highlight_note`, `hidden`, `requires_promo`, `paused`, `sort`.
`ticket_tiers`: name, price, quantity, hidden, sort (released in order when the ticket says so).
`taxes_fees` (organizer-wide: name, `tax` | `fee`, `percent` | `fixed`, rate, auto-add) and
`ticket_taxes_fees(ticket_type_id, tax_fee_id)`.

### Capacity

Available units for a ticket on a date = its quantity (per date or total) minus units held by orders in `reserved`,
`awaiting_payment`, `awaiting_transfer`, `completed`; also bounded by the date's capacity (tickets only) and by each
active **kuota bersama** (`capacity_groups` + `capacity_group_tickets`). Expired and cancelled orders release units.
Checks and the order insert happen in one synchronous `write(...)` in the Durable Object: no overselling. A manual
order may override with a recorded reason.

### Questions

`questions`: `event_id`, `applies_to` (`order` | `attendee`), `ticket_type_ids` (null = all), `type` (`text`,
`textarea`, `radio`, `checkbox`, `select`, `multi_select`, `date`, `phone`, `address`), `title`, `description`,
`options`, `required`, `hidden_at_checkout`, `parent_id` + `show_when` (follow-up), `blocking_values` +
`blocking_message` (eligibility), `sort`. `answers`: order or attendee, question, value.

### Promo codes

`promo_codes`: code (case-insensitive), `discount_type` (`none` | `percent` | `fixed`), `discount_scope`
(`per_ticket` | `per_order`), amount, `ticket_type_ids` (null = all), `max_uses`, `expires_at`. An unlocking code
reveals `requires_promo` tickets. `?promo=CODE` applies it on the event page.

### Orders, attendees, check-ins

`orders`: `code` (e.g. `AC-7K2Q9`), `token`, `event_id`, `date_id`, `status`, contact (name, email, WhatsApp),
`subtotal`, `discount`, `tax`, `fee`, `total`, `refunded`, `promo_code_id`, `reserved_until`, `payment_method`
(`duitku` | `transfer` | `cash` | `free`), Duitku reference, `paid_at`, `payment_reported_at`, `source` (`online` |
`manual`), `notes`, timestamps. `order_items`: ticket or tier, unit price, quantity, discount, tax, fee.
`order_log`: action, actor, detail, time (the timeline).

| Status | Meaning |
|---|---|
| `reserved` | step 1 done; units held until `reserved_until` (order timeout). |
| `awaiting_payment` | Duitku transaction created; held until Duitku's expiry. |
| `awaiting_transfer` | transfer manual chosen; tickets issued as unpaid; held for the hold period. |
| `completed` | paid or free. |
| `cancelled` | by the buyer (leaving checkout, or "Tidak bisa hadir" with nothing to return) or the organizer; units released. |
| `expired` | not paid in time; units released (alarm, and checked lazily on read). |
| `needs_refund` | paid, and the money must go back: it arrived after expiry when units were gone, its date was cancelled, or the buyer cannot attend the new date. Units released. |

Refunds are recorded (`refunded`, log entry); money moves outside the app. A Duitku callback is accepted only with a
valid signature and the exact amount; for an `expired` order it completes the order if every unit is still available,
otherwise sets `needs_refund`.

`attendees`: `code` (QR payload), order, ticket type, date, name, email, WhatsApp, `status` (`active` |
`cancelled`), `notes`. `checkin_lists`: name, description, ticket type ids, date id, opens/closes, `code`, access
code, visibility flags. `checkins`: attendee, list, action (`in` | `out`), actor, time.

## Public site

| Path | Page | Rendering |
|---|---|---|
| `/` | Organizer page: name, logo, about, upcoming events (the price of the cheapest ticket on sale now or later; products do not count), past events tab | Hono JSX (SSR, no JS) |
| `/acara/:slug` | Event page: cover, title, dates, venue/map link, sections, ticket box | SSR + checkout island |
| `/checkout/:code` | Steps 2–3 (the token kept in a cookie for the order) | React entry |
| `/pesanan/:code` | Order page, step 4 (needs the token) | React entry |
| `/tiket/:attendeeCode` | One ticket with QR, printable (needs the order token) | React entry |
| `/cek-pesanan` | Find an order by code + email or WhatsApp | React entry |
| `/checkin/:code` | Check-in app | React entry |

Own React entry and stylesheet (pattern of `infaqlink/site/`), OG tags, sitemap. Draft events answer 404 except
`?pratinjau` for signed-in staff. Archived events show "Acara sudah berakhir".

### Checkout (four steps, Hi.Events' flow)

Header on steps 2–3: event title, date, **Langkah N dari 4**, countdown **Sisa waktu mm:ss**, and **Batalkan**
("Pesanan Anda akan dibatalkan"; releases units).

1. **Pilih tanggal & tiket** (on the event page). Recurring: "Jadwal mendatang" list with "Lihat kalender", then a
   time picker when the day has several sessions ("Sisa 4 kursi", "Habis"). Tickets by category: price or "Mulai
   Rp…", steppers within limits, donation input, sale-window and sold-out messages, highlight, "Punya kode promo?".
   **Lanjut** reserves (the server re-checks everything).
2. **Data pemesan**: name, email, WhatsApp, order questions; one card per attendee (per the event's setting) with
   attendee questions and follow-ups; "Salin data saya ke peserta pertama" / "ke semua peserta"; blocking answers
   stop the order with the organizer's message. **Lanjut ke pembayaran**, or **Selesaikan pesanan** when free.
3. **Pembayaran**: summary and a method choice when both are on. Duitku: QRIS inline or POP, live status
   (WebSocket, polling fallback). Transfer manual: instructions with the order code, "Bayar sebelum …", **Saya sudah
   bayar**; tickets are issued as unpaid.
4. **Pesanan selesai** (the order page): "Sampai jumpa di …!", order code, date, location (online link once paid),
   total and status, tickets (**Lihat tiket**, **Cetak semua tiket**), **Tambahkan ke kalender** (`.ics`), the
   post-checkout message, and "Simpan link ini" with copy and WhatsApp share. The buyer may edit attendee names until
   the event starts.

## Moving or cancelling a date

The event, the order, the ticket, and its QR code stay the same: a ticket follows its date (`event_dates`), so nothing is
ordered again. What this adds is that the buyers know, and that money and seats are settled.

**Which orders count.** The orders that hold units on the date at that moment: `completed`, and `reserved`,
`awaiting_payment`, `awaiting_transfer` within their time. A date without them is edited as simply as before.

### Moving ("Ubah jadwal")

Every change of a date's start or end: Pengaturan acara (one-off event), the date dialog, Geser waktu and Ubah durasi in Ubah
massal. After **Simpan** a second dialog says how many orders and attendees are affected, shows the old and the new time,
and asks:

- **Beri tahu pembeli** (default on). Off is for a corrected typing error: no email, no notice, no refund offer. The
  timeline of each order still shows it.
- **Alasan**, required when buyers are told (at most 300 characters). They read it.
- **Tawarkan refund** (default on) with the last day to ask: 7 days from now by default. It ends at 23.59 that day, and
  never later than the new start. A new start in the past offers none.

It also names what keeps its own fixed time and does not move along: sale periods of tickets, opening hours of check-in
lists, and expiry of promo codes, each with its time; and reminds that text and pictures may mention the old date.
The server refuses a move without these answers when the date has orders (409).

What the buyer gets:

- The email **Jadwal berubah**: old and new schedule, reason, last day for a refund.
- "Jadwal berubah" with the old and new schedule on the order page, the ticket page, and in checkout.
- **Tidak bisa hadir** on the order page until the last day. A buyer who can come does nothing.

**Tidak bisa hadir** is for the whole order and cannot be undone; the dialog says so, and that all its tickets stop
working. In one write the order changes status, so its units can be sold again. When money must go back, the buyer fills in
where (bank or e-wallet, number, name) and the order becomes `needs_refund`; otherwise it is `cancelled` at once.

| Case | Answer |
|---|---|
| A date moved twice | The old schedule shown is the one the buyer ordered; when the date is back there, the one before the last move. The reason is the last one. The latest last day of the offers counts, never past the start: a later move does not take an offer back. |
| Ordered after the move | No notice and no offer (`last_order_id` on the change). |
| Checkout open while the date moves | It was started before, so it counts as before: notice in checkout and on the order page, with the offer. No separate email; "Pesanan selesai" carries the old schedule too. |
| Duitku payment after the move | Completes as always, with the notice. |
| Duitku payment after the cancellation, or after "Tidak bisa hadir" | `needs_refund`, as for any cancelled order. |
| Unpaid transfer order | Stays valid. Its deadline stays, but never past the new start; a manual unpaid order, held until the date ends, follows the new end. "Tidak bisa hadir" cancels it at once. |
| Transfer sent but not confirmed yet | Also cancelled at once. The organizer still sees it under "Menunggu konfirmasi transfer"; Tandai lunas then makes it `needs_refund`. |
| Someone of the order is checked in | The buyer cannot ask; the page says to contact the organizer. A check-out undoes a wrong scan. |
| Partly refunded, or with a cancelled attendee | May ask. To return: what was paid minus what was recorded as returned. The organizer decides on less with a partial refund. |
| Fully refunded or free | May ask; nothing to return, so cancelled at once. |
| Manual order | Same rules, through its order link. |
| Two requests at once | One write each: the second finds the order no longer active (409), and units go back once. |

### Refund destination

`refund_targets` holds bank, number, and name of one order. Only a Pengelola reads it, on the order sheet
(`/api/admin/...`). It is never in the check-in app, a public answer (which says only that it is filled in), an email, the
timeline, or a CSV. It is deleted when the refund is recorded in full or the order is cancelled. A backup made in between
contains it.

The buyer of any `needs_refund` order may fill it in on the order page, once. It cannot be changed there: the order link is
often shared with the people who come along, and one of them could point the money elsewhere. A wrong number is
corrected by contacting the organizer. The email **Permintaan refund** tells the buyer that the request was made; the organizer gets
one too, without the destination (see "Email to the organizer").

The organizer returns the money outside the app and records it with Catat refund.

### Cancelling a date or a one-off event

One mechanism, two buttons: **Batalkan tanggal** in Jadwal (recurring event) and **Batalkan acara** in Pengaturan acara >
Zona bahaya (one-off event, which has one date: cancelling the event is cancelling that date). Pengelola only.

A confirmation shows the numbers: orders and attendees, how many paid and how much to return, how many are cancelled
without a refund, and how many people are already checked in. With orders, a **reason** is required: the buyers read it. In
one write the date is cancelled, paid orders become `needs_refund`, and free and unpaid ones `cancelled`. The buyers get the
email **Acara atau tanggal dibatalkan**. The server refuses it without the confirmation or the reason when the date has
orders (409).

The dialog says what can be undone and what cannot: the sale can be opened again (**Buka lagi**), the orders do not come
back, and an email that was sent cannot be taken back. Dates cancelled before this version keep their orders as they were:
open and cancel one again to settle them.

**Afterwards.** Nothing can be ordered (public page, checkout, manual order), and the tickets are refused at check-in. The
event page stays reachable while the event is live and says "Acara ini dibatalkan" with the date it had, without the
reason (that is for the buyers); the front page no longer lists it. The organizer sees the badge **Dibatalkan** in the
event list and the workspace. The event stays under Mendatang until the date it had has passed, then under Berakhir.
Archiving remains a separate step: it hides the page, and buyers lose the explanation.

**A recurring event has no such button.** It would have to guess: some of its dates have taken place, and those orders must
stay as they are. Zona bahaya points to Jadwal, where the organizer selects the dates (a whole month at once) and cancels
them with the same dialog and one reason.

| Case | Answer |
|---|---|
| Free event, or free orders | Cancelled at once; no money in the email. |
| Seats, kuota bersama, promo codes | Released: the orders hold no units any more, and a code's use comes back; for an order with money to return, once the refund is recorded. |
| Checkout open (`reserved`) | Cancelled; the checkout says that the event was cancelled. No email: the buyer sees it there. |
| Unpaid transfer | Cancelled. If the buyer says they sent it, it stays under "Menunggu konfirmasi transfer"; Tandai lunas makes it `needs_refund`. |
| Duitku payment that arrives afterwards | `needs_refund`, also when the order had expired before the cancellation. |
| The buyer pressed "Tidak bisa hadir" before | Nothing changes: their order ended already, with its refund and destination. They get no second email. |
| The event's date has passed | Allowed, for an event that did not take place; the dialog says that the date has passed. |
| Tickets already checked in | Counted in the dialog. Their orders are settled like the others; the check-in history stays. The organizer may return less with a partial refund. |
| The date is changed after the cancellation | Still cancelled until it is opened again. The ended orders keep showing the date they were cancelled on. |

### Buyers email cannot reach

Orders without an email, those whose email failed, and all of them when SMTP is not set up or the template is off. The event
dashboard (Pengelola) lists each such change of the last 30 days; its list opens WhatsApp per order with the message
filled in. Only the last move of a date is listed.

**Sudah dihubungi** is a tick per order in that list, stored (`change_contacts`) with who set it and when, so every
Pengelola sees the same; it can be taken back. Pressing WhatsApp does not set it: only the organizer knows whether the
message was sent. The dashboard and the list count who is left. The tick belongs to one change: a second move of the date
is a new change, with a new list where nobody has been contacted. A list with everyone ticked stays, so a wrong tick can
be undone.

### Many orders

- Moving writes the date and one `date_changes` row, whatever the number of orders. Notices are worked out when a page is
  read. Cancelling changes all orders of the date in one statement.
- The alarm queues the emails: 50 orders per step, then sends them (`deliverDue`), then wakes a second later for the next
  50. The write lock is free in between, and the email of a new order waits behind at most 50 others.
- Measured with 1,000 orders: the move writes 7 rows, the cancellation about 3,000, and queuing the emails about 4,000
  (`reschedule.test.ts`). Sending them writes a few rows more per email (estimated 6,000). The Free Plan allows 100,000 a day.
- The organizer's mail provider may allow fewer emails a day (Gmail about 500). What it refuses is tried again for some
  hours, then fails and joins the WhatsApp list.

### The dialogs

The title and the buttons of "Ubah jadwal", "Batalkan", and the buyer's "Tidak bisa hadir" stay on screen; what is in between scrolls
(`app/schedule/FixedDialog.tsx`). The size follows the visible part of the page (`visualViewport`), so a phone's keyboard does
not cover the buttons.

### Later (not built)

- **Ditunda tanpa tanggal baru**: sales stop, buyers are told, orders stay; the new date follows as a move.
- **Pindah tanggal untuk satu pembeli**: one order to another date of a recurring event, with a free seat there.

## Email

Sent to the buyer's address when an admin has set up SMTP (Pengaturan > Email (SMTP)) and the order has an email:

| Email | When |
|---|---|
| Pesanan selesai | A free order is placed, Duitku confirms, a transfer is marked paid, a paid manual order is made. Links to the tickets and the order |
| Instruksi transfer | The buyer chooses transfer manual, an unpaid manual order is made. Amount, deadline, instructions |
| Pesanan dibatalkan | The organizer cancels the order (with the recorded refund) |
| Pengembalian dana | The organizer records a refund |
| Dana akan dikembalikan | A payment arrives for an order that can no longer be filled |
| Jadwal berubah | The organizer moves a date and tells the buyers. Paid, free, and unpaid transfer orders |
| Acara atau tanggal dibatalkan | The organizer cancels a one-off event or a date |
| Permintaan refund | The buyer cannot attend the new date and money must go back (without money: Pesanan dibatalkan) |

Nothing is sent when the buyer leaves checkout or an order expires. The write that changes the order queues the mail;
the alarm sends it about a second later and retries (1 min to 6 h). The order sheet shows each mail's status (kept 30
days) and **Kirim ulang email** (Pengelola): the mail for the current status, to the current address. Links use the
address the site had when the order was made (`orders.origin`).

### Email to the organizer

When a buyer chooses "Tidak bisa hadir" and money must go back: the event, the order code, the buyer's name, the amount, and
a link that opens the order after signing in (`/app/acara/:id/pesanan?buka=<order id>`). Never the bank account. Nothing for
an order without money to return, and none when the organizer cancels a date: they did that themselves. Fixed text, no
template (`refund-notice.ts`).

- **To whom**: the email address in Pengaturan > Penyelenggara > Kontak (also when the field holds a number and an address).
  The organizer chose it, and buyers write there about refunds already. Without one: at most five active Pengelola who
  signed in with Google, at the address Google verified. An address on an account that never did is not used. With nobody
  to mail, or without SMTP, the dashboard shows it. The Kontak field says that refund requests go there.
- **Many requests**: each address gets at most one of these emails per hour, so at most 24 a day. The first request is mailed
  at once; the ones in the next hour wait and go out as one email at the end of it. It lists the newest 20 and says how many
  more there are.
- **Safety**: queued after the buyer's request is saved, in a transaction of its own. If that fails, the request and the
  buyer's email stand. The outbox tries a failed email again for some hours; after that the dashboard is what is left.
- Stored nowhere else: the outbox row's `ref` holds the order ids (`event:refund-notice:12,15`). No migration.

### Template email

Pengelola edit each email's subject, heading, body, button label, and whether it is sent: for all events
(`/admin/email`) and per event (`/app/acara/:id/email`). An event uses its own template, else the one for all events,
else the built-in text; removing one falls back to the next. Duplicating an event copies its own templates.

- The body is plain text with `{{variables}}`; a variable the email does not know is refused on saving. A paragraph whose
  variable is empty is left out (the amount paid, on a free order). The order's details, its links, and the footer
  are fixed around it.
- Live preview from a made-up order, unsaved edits included; **Kirim tes** sends the same to any address.
- A template turned off is not sent by itself; **Kirim ulang email** on an order still sends it.

## Server shape

- Plugin `event`: migrations `event_0001_...`, RPC methods prefixed `event`, `alarm` (expire orders and holds, check
  stale Duitku transactions), `serverApi` for the Duitku callback, `fetch` and WebSocket hooks for payment status and
  check-in counts (`afterWrite` notifies sockets).
- Server code split by topic inside the plugin (`events.ts`, `dates.ts`, `tickets.ts`, `checkout.ts`, `orders.ts`,
  `checkin.ts`, `reports.ts`); all SQL inside the Durable Object.
- Pure modules with unit tests: `recurrence.ts`, `pricing.ts` (subtotal, discounts, tax and fees, rupiah rounding),
  `availability.ts`.
- Images (cover, logo, gallery) in R2 through `upload` routes.
- Rate limits on public checkout routes; Turnstile on step 1 as a setting, off by default.

## Out of scope

Reserved seating, box office (Enterprise), SSO, 2FA, team access per event, Stripe, multi-currency, VAT, multiple
organizers, subscriptions and platform fees, super-admin tooling (spam checks, messaging tiers, feature flags,
announcements), REST API keys and OAuth, free-form (drag and drop) ticket designer, XLSX, address autocomplete, page-view
analytics, more than one language.

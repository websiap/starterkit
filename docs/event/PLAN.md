# GelarEvent: plan

Phases in order; each ends with `bun run check` and `bun run test` green and something usable. See SPEC.md.

## 0. Project setup (done)

- [x] `bun run init-project acara` on `usecase/event`.
- [x] `src/project/config.ts`: `appName`, `disabled: ['home', 'notes']`, `areas: 'combined'`, `roleLabels`
      (Pengelola, Petugas).
- [x] Plugin skeleton `src/features/event/` (`plugin.ts`, `client.ts`, `/`, `/app`, `/app/acara`, `/admin`),
      `AGENTS.project.md`, README header.
- [x] Shared UI on `main` (`src/ui/`): PageHeader, EmptyState, RowActions (Zona bahaya), ConfirmDialog, FormSheet
      (unsaved-changes guard), StatCard (period comparison), tabs, `success`/`warning` badges. The starter already
      had DataTable (search, facet filters, pagination, URL state) and `useUnsaved`.
- Moved to the phase that first needs them: the R2 bucket (phase 1, covers), `settings.ts` (phase 3, organizer
  profile and Duitku), date-time picker and calendar (phase 1, decided there: they need a dependency).

## 1. Events, dates, tickets (organizer side) (done)

- [x] Migration `event_0001`: events, dates, per-date ticket settings, locations, ticket categories, ticket types,
      tiers, taxes and fees.
- [x] `recurrence.ts` with tests (daily, weekly multi-day, monthly by date and by week position, several times per
      day, until/count, exclusions, cap, regeneration keeping customized dates and dates with orders). Times use the
      fixed offsets of WIB, WITA, and WIT (no daylight saving), so no time zone library.
- [x] Event list (tabs, search, cards, duplicate, archive/restore, delete), create dialog, `EventWorkspace` (header
      with status control, grouped navigation), Pengaturan acara (Detail, Lokasi, Jenis acara, Zona bahaya),
      Lokasi page.
- [x] Tiket & produk: categories, ticket sheet with summary rows and live preview, all price types, tiers, reorder
      (move up/down; no drag and drop yet).
- [x] Jadwal: rule sheet with summary sentence and date count, list by month, calendar, add/edit date, bulk edit,
      date page with per-date ticket settings, cancel/reopen/delete.
- [x] Event dashboard: setup checklist and status line; publish check dialog and celebration dialog.
- Dates and times use the browser's own inputs (`date`, `time`, `datetime-local`) and a month grid of our own: no
  new dependency.
- Moved: cover images and the R2 bucket go to phase 8 (Desain halaman), where covers are uploaded. "Lihat halaman"
  and "Pratinjau" open the public page that phase 2 builds.
- Sold counts and "has orders" checks return zero until orders exist (`ordersByDate`, `soldByTicket`); phase 2
  fills them in.

## 2. Public pages and free checkout (done)

- [x] Migration `event_0002`: orders, items, attendees, order log, and `event_rate` (rate limits, left out of backups).
- [x] `/` organizer page, `/acara/:slug` (server-rendered details, social tags, canonical URL), `/sitemap.xml`. Public
      pages have their own document and stylesheet (`site/`), with the React island `site/main.tsx`.
- [x] `availability.ts` (what shows, price on the date, units left per ticket, tier, and date) and `pricing.ts`.
- [x] Step 1 ticket box (date, then time when a day has several sessions; quantities, tiers, donation amount) →
      reserve; step 2 buyer and attendee details with "salin data saya", countdown, Batalkan; step 4 order page.
- [x] Expiry: a reserved order past its time reads as expired at once and frees its units; the `alarm` marks it.
- [x] Order page with the private link (copy, WhatsApp), `.ics`, tickets with QR codes (`uqr`), print one or all,
      `/cek-pesanan` (code plus email or WhatsApp).
- [x] Tests: no oversell (also with simultaneous buyers), date capacity across tickets but not products, per-order
      limits, tiers released in order, donations, cancel and expiry, lookup, rate limit, drafts hidden.
- Paid orders stop at step 2 with a message until phase 3 adds payment.
- Public calls are rate limited per IP: reserve 20 per 10 minutes, lookup 10 per 15 minutes.

## 3. Payments (done)

- [x] Organizer settings (`settings.ts`, Pengaturan > Penyelenggara and Pembayaran): about and contact (public),
      Duitku merchant code, API key (a starter secret, or `DUITKU_API_KEY`), mode, QRIS method code, and default
      transfer instructions. Pengelolaan > Pembayaran shows the state, the callback URL, and tests the connection.
- [x] Per-event settings (Pengaturan acara > Checkout, Pembayaran): order timeout, Duitku on/off, transfer manual
      with its own instructions, hold hours, and whether unpaid orders may check in (used in phase 5).
- [x] Migration `event_0003`: Duitku transactions (`event_payments`, merchant order id `CODE-n`).
- [x] Step 3: QRIS (the code on the page), POP (bank VA and e-wallets in Duitku's window), or transfer manual. Duitku
      is called between writes (`steps`), never under the write lock. A transaction holds the tickets 15 minutes.
- [x] Live status: the order's pages keep a WebSocket (`/api/publik/pesanan/:code/status`), refetch when visible
      again, and poll every 5 s when the socket keeps failing.
- [x] Callback (`serverApi` `/api/webhook/duitku`): signature with the stored key, exact amount, idempotent; a late
      payment completes while its tickets fit, else the order is `needs_refund`; a second payment of a completed
      order is logged for a refund.
- [x] Alarm: asks Duitku about overdue transactions (a lost callback), then expires overdue orders.
- [x] Transfer manual: tickets issued as unpaid (marked BELUM LUNAS), instructions with the order code, deadline,
      "Saya sudah bayar"; the event dashboard lists transfers to confirm, Tandai lunas (an expired one only while its
      tickets fit).
- [x] Setup checklist and publish check: paid tickets need Duitku or transfer manual.
- Waiting orders (reserved, awaiting payment or transfer) hold their units only until `reserved_until`.
- Not checked against a real Duitku account yet (only mocked in tests): the QRIS and POP calls, POP's script, and the
  callback from Duitku's servers. Try it in sandbox mode before going live.

## 4. Orders and attendees (done)

- [x] Migration `event_0004`: `event_order_items.cancelled`, so one cancelled attendee gives its unit back (items hold
      `quantity - cancelled`).
- [x] Pesanan (`orders.ts`): search, facets (status, tiket, refund, sumber) and a date select for recurring events,
      table (pelanggan with copy, code and item count, jumlah with breakdown, status with "sampai 14.05" and
      "Pembayaran dilaporkan", refund badge, sumber), CSV with the same filters. Checkouts left before choosing how to pay
      are not listed. Workspace navigation shows counts.
- [x] Order sheet: summary, items, attendees (open each), Duitku transactions, internal notes, timeline; Tandai lunas,
      Batalkan ("Juga catat refund"), Catat refund (penuh/sebagian; a fully refunded `needs_refund` order becomes
      cancelled), Ubah data pemesan, Salin link pesanan, Kirim via WhatsApp. A Duitku payment that arrives after the
      organizer cancelled becomes `needs_refund`.
- [x] Buat pesanan manual / Tambah peserta (`capacity.ts` checks quantities and capacity, ignoring visibility, sale
      windows, and per-order limits): paid cash, paid transfer, unpaid (held until the date ends, then Tandai lunas), or
      free; a full ticket or date asks "Tambahkan tetap (lewati kuota)" and the timeline records it.
- [x] Peserta (`attendees.ts`): table, facets (status Aktif/Belum lunas/Dibatalkan, tiket), date select, CSV; attendee
      sheet with details, notes, Ganti jenis tiket (same seat and price; tiered tickets not offered), Buka tiket,
      Batalkan peserta (releases the unit, amounts stay). Buyers rename attendees from the order page until the date
      starts.
- Answers to questions join in phase 7, check-in columns and history in phase 5.

## 5. Check-in (done)

- [x] Migration `event_0005`: check-in lists, check-ins (in/out, actor), and link sessions (`event_checkin_sessions`,
      left out of backups). Every event starts with "Check-in utama" (existing events got one in the migration);
      Duplikat copies the lists with new links and codes.
- [x] Daftar check-in (`/app/acara/:id/checkin`): cards with state (Aktif, Belum aktif, Kedaluwarsa), tickets and date,
      progress, access code; dialog (name, staff note, tickets all/pick, date, opens/closes, what staff without an account
      see: order details, notes); Buka check-in, Salin link, Ganti kode akses (signs link sessions out), Hapus (not the
      last list).
- [x] Check-in app (`/checkin/:code`, `checkin.ts`): signed-in staff go straight in; others enter the six-digit access
      code once (wrong codes limited per IP: 10 per 15 minutes) and get a 7-day session. Pindai: camera (the browser's
      `BarcodeDetector`, else `jsqr` loaded on demand for Safari; camera choice, flash) or USB scanner mode, plus typing
      the code; a full-screen result (Berhasil masuk, Sudah masuk "… lalu", Tidak bisa masuk with the reason: other list,
      other date, cancelled, unpaid unless the event allows it, list not open or closed), sound on/off. Cari: name,
      email, WhatsApp, ticket or order code, check in/out by hand. Statistik: progress, per ticket, per minute over 30
      minutes, latest; date filter for recurring events. Live across devices (WebSocket `checkin:<list>`), offline
      banner.
- [x] Peserta: Check-in column, filter, and sort; the attendee sheet shows the check-in history.
- A list for every date of a recurring event lets a ticket in on its own day (12 hours before to 6 hours after).
- Offline check-in (queueing scans without a connection) stays in "Later".

## 6. Dashboards and reports (done)

- [x] Organizer dashboard (`/app`, `reports.ts`): period (Hari ini, 7/30/90 hari, Tahun ini) with KPIs against the
      period before (Penjualan kotor, Pesanan, Peserta, Tiket terjual, Pajak, Biaya), sales chart (`BarChart` from
      `src/ui`, days or weeks past 92 days), Acara mendatang (next dates, sold/capacity), Pesanan terbaru; first run: a
      welcome card with Buat acara and a checklist (profile, payments).
- [x] Event dashboard: KPIs (Penjualan kotor, Pesanan selesai, Peserta, Tiket terjual, Refund) for Seluruh acara,
      7/30/90 hari pertama, 7/30 hari terakhir (the last ones compare), check-in line, sales chart, Aktivitas terbaru.
      Date page: Penjualan kotor and Check-in tiles.
- [x] Laporan, event (`/app/acara/:id/laporan`: Penjualan per tiket, Penjualan harian, Ringkasan per tanggal) and
      organizer (`/app/laporan`: Ringkasan pendapatan, Performa acara, Check-in): period presets or a custom range,
      table with a total row, CSV.
- A sale is an order paid or completed (free ones too), on the local day it was paid; refunds count with the sale they
  return (no refund date is stored). Kode promo and Pajak reports come with phase 7.

## 7. Questions, promo codes, taxes and fees, shared capacity (done)

- [x] Pajak & biaya (`taxes.ts`, migration `event_0006`): organizer rules at `/admin/pajak` (persen or nominal per unit,
      "Tambahkan otomatis ke tiket baru"), chosen per ticket in the ticket sheet. `pricing.ts`: taxes on the discounted
      base, fixed fees per unit, a free line stays free; every order item keeps its charges by name
      (`event_order_item_charges`). Receipts in step 2, the order page, and the order sheet; Tampilan harga (harga dasar
      / termasuk pajak & biaya) in Pengaturan acara; organizer report "Pajak & biaya". Manual orders are charged too,
      "Gratis (undangan)" is not.
- [x] Kuota bersama (`groups.ts`, `event_0007`): capacity per date shared by several tickets; Aktif stops sales,
      Nonaktif only tracks. Checked in reserve, manual orders, and availability; copied with the event.
- [x] Kode promo (`promos.ts`, `event_0008`): Persen, Nominal (per tiket or sekali per pesanan), Tanpa diskon
      (unlocks "khusus promo" tickets); a code for all tickets also unlocks them. Tickets, use limit, expiry; uses
      counted in the reserving write (a cancelled checkout gives its use back); a used code cannot be deleted.
      "Punya kode promo?" and `?promo=` in the ticket box; event report "Kode promo".
- [x] Pertanyaan pendaftaran (`answers.ts` pure, `questions.ts`, `event_0009`): order and attendee columns, types
      (teks, paragraf, pilihan tunggal, dropdown, pilihan ganda, kotak centang, tanggal, telepon, alamat), tickets,
      wajib, hidden at checkout (staff fill it), follow-ups, eligibility with a message; reorder, duplicate; "Pakai data
      pemesan untuk semua peserta". Answers checked before anything is written; shown in the order and attendee sheets
      (Pengelola edit them), in both CSVs, and in check-in (lists may show them to staff without an account).
- Left out: the separate "Pratinjau checkout" for a chosen ticket (the question sheet previews its own field), and
  "Lihat pembelian" per ticket.

## 8. Page design and SEO (done)

- [x] R2 binding `FILES` → `acara-files` (`media.ts`: bytes sniffed, 2 MB, random keys, `/media/:key` cached a year;
      files nothing uses are deleted, a duplicated event shares its images). The browser shrinks images first
      (`app/image.ts`: WebP, at most 1600 px).
- [x] Desain halaman (`design.ts`, `app/DesignPage.tsx`): cover, accent, Klasik/Fokus, section order and visibility,
      FAQ, gallery (up to 12); live preview of the real page (Desktop/Ponsel) with the unsaved draft
      (`?pratinjau&desain=`, staff only); "Perubahan belum disimpan" guard. Setup checklist step "Atur halaman".
- [x] SEO in Pengaturan acara (title, description, indexing; noindex leaves the sitemap); og:image from the cover.
- [x] Halaman penyelenggara (`/admin/penyelenggara`, migration `event_0010`): logo (also in every public header),
      cover, accent for all public pages, show past events; about, contact, website, Instagram now shown on `/`.
- [x] Checked in a browser: uploads, editor with live preview (Desktop/Ponsel), Fokus layout, organizer page.

## 9. Ticket design

- [x] Desain tiket (`design.ts`, `app/TicketDesignPage.tsx`, `/app/acara/:id/desain-tiket`): logo, accent, date display,
      note; stored in `events.design` under `ticket` (no migration), saved apart from the page's design.
- [x] One ticket card (`site/TicketPage.tsx`) for the buyer, print, and the editor's preview
      (`/acara/:slug/contoh-tiket?pratinjau&desain=`, staff only); wide or one column by its own width.
- Left for later: a header image on the ticket, choosing which details show.

## 10. Order emails

- [x] `mails.ts` on the starter's `mail` outbox: completed, transfer, cancelled, refunded, needs_refund; text and HTML;
      `event_0011` keeps the site's address on each order for links in mail sent by the alarm or Duitku's callback.
- [x] Delivery through the plugin's alarm: `afterWrite` schedules it (`scheduleMail`), `runAlarm` sends and retries.
- [x] Template email (`mail-templates.ts` pure, `mail-http.ts`, `app/MailTemplates.tsx`, `event_0012`): for all events and
      per event, variables, live preview, test email, on or off.
- [x] Order sheet: status of each email, Kirim ulang email; dialogs say when the buyer is told by email.

## 11. Bulk manual orders (done)

- [x] Tambah massal: `bulk-orders.ts` over `createManualOrder`, `parseBulkOrder`, `app/orders/people.ts` (reads the paste;
      the starter's `PasteImport` takes the first row as headings and cannot show links afterwards),
      `app/orders/BulkOrderSheet.tsx`, routes `pesanan/massal` and `pesanan/massal/pratinjau`.

## Renamed to GelarEvent (0.3.3)

- [x] 2026-12-26: only the app's visible name (`appName`, the installer title). `src/project/worker.ts` accepts the old
      session cookie. Tried on a real 0.3.2 app: upgraded in place, and its backup loaded into a new database.
- [x] 2026-12-26: released as `event/v0.3.3`.

## Starter merged after 0.3.3

- [x] 2026-12-26: the starter's PR #38. Signing up is closed whatever the database holds; in Google-only mode a Petugas is
      added by their Google email. Released in 0.4.0.

## 12. Moving or cancelling a date with orders (stage 1 done, released in 0.4.0)

SPEC "Moving or cancelling a date". Stage 1:

- [x] Migration `event_0014`: `event_date_changes`, `event_refund_targets`, `event_dates.rule_starts_at`,
      `event_orders.date_change_id`.
- [x] Server: moving with the organizer's answers (all four ways), cancelling that settles the orders, the numbers and
      warnings before both, a moved date not generated again.
- [x] Buyer: notice on the order page, ticket page, and in checkout; "Tidak bisa hadir"; refund destination.
- [x] Email: Jadwal berubah, Tanggal dibatalkan, Permintaan refund; queued by the alarm in batches.
- [x] Organizer: the dialogs, the destination on the order sheet, the WhatsApp list on the dashboard.
- [x] Tests: the table of cases in SPEC, privacy of the destination, 1,000 orders; the upgrade of a 0.3.3 database; a run
      through it in a browser at 1280 and 390.
- [x] 2026-12-27: built and tried. A 0.3.3 database with orders opens and works; release notes are written as 0.4.0.

Added before 0.4.0 (2026-12-27, the user's choice after the review):

- [x] "Batalkan acara" for a one-off event, through the same dialog, write, email, and refunds as a date; a reason is now
      required for both when there are orders. The event page and the workspace say that it is cancelled.
- [x] "Sudah dihubungi" per buyer in the WhatsApp list: `event_0015` (`event_change_contacts`), with who is left.
- [x] Tests for the cases in SPEC, and a run through both in a browser at 1280 and 390.

- [x] 2026-12-27: released as `event/v0.4.0`. `event_0014` and `event_0015` are frozen.

Stage 2 (later, not started): postponing without a new date; moving one buyer to another date of a recurring event.

## 13. Refunds in sight (done, released in 0.4.1)

SPEC "Event dashboard", "Email to the organizer", "The dialogs". No migration.

- [x] "Perlu refund" on the event dashboard and, per event, on the organizer dashboard (`waitingRefunds`,
      `app/WaitingRefunds.tsx`, `GET /api/admin/refund`).
- [x] Email to the organizer about a refund request (`refund-notice.ts`), at most one per address per hour; its link opens the
      order (`?buka=`).
- [x] The dialogs of moving and cancelling keep their title and buttons on screen (`FixedDialog.tsx`), and
      so does the buyer's "Tidak bisa hadir".
- [x] The section menu on a phone names Dasbor (its value was empty, which a Select shows as nothing chosen).
- [x] 2026-12-27: `refund-notice.test.ts`; a browser at 1280x620, 1200x750, and 390x660, the last also with a simulated keyboard.
- [x] 2026-12-27: released as `event/v0.4.1`.

## 14. Links between /app and /admin (done, released in 0.4.2)

A router link from one area to the other ended at "Halaman belum bisa dimuat."; the starter fixed it (PR #40). No migration.

- [x] Every such link listed from the parsed source and pressed in a browser on built 0.4.1 and 0.4.2, as Pengelola and Petugas.
- [x] Petugas no longer see two links to pages of Pengelola: `TicketSheet.tsx` (/admin/pajak) and `EventMailPage.tsx`
      (/admin/email). They landed on Dasbor.
- [x] 2026-12-28: tagged as `event/v0.4.2`.

## 15. Read-only for Petugas, and unsaved forms (0.4.3, done, not released)

The user approved both after 0.4.2. No migration, no change of server rules.

- [x] Petugas read a ticket without "Simpan" (`TicketSheet.tsx`), and cannot open the selects of Pengaturan acara: a disabled
      fieldset does not stop a Select in Chrome, so each has `disabled` too.
- [x] Every control Petugas see was pressed in a browser: none sends a request the server refuses. Check-in still works.
- [x] `useUnsaved` in the sheets of tickets, questions, the schedule rule, attendees, manual and bulk orders, and in the tickets
      of a date. Before, only Batal, X, Esc, and a click outside asked.
- [x] The rest of the forms: the sections of Pengaturan acara, every small dialog, and the note in an order. One guard per page
      (`UnsavedGuard` in `app/Unsaved.tsx`, in `EventWorkspace`), to which each form reports: the router takes one blocker.
- [x] Pengaturan acara: saving one section dropped the unsaved input of the others, and wrote back settings that someone else
      had changed meanwhile. A section now keeps and sends only its own changed fields, over the settings saved by then.
- [x] Saving an attendee's answers also saved and closed the attendee sheet behind the dialog (React passes the submit on).
- [x] Pressed in a browser at 1280 and 390: 35 forms, every way out, changed and unchanged, and leaving after a save.

## Later (decide when needed)

A private address for refund requests, apart from the public Kontak (the user kept Kontak for 0.4.1, 2026-12-27) · Email to each attendee, reminders, messages to all attendees · waitlist with expiring
offers · affiliate links (`?ref=`) · lineup and speaker profiles · embeddable widget · outgoing webhooks · Turnstile at
checkout · offline check-in.

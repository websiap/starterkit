# Event management: plan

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

## 2. Public pages and free checkout

- [ ] `/` organizer page, `/acara/:slug` (SSR, OG tags, sitemap), public React entry and stylesheet.
- [ ] `availability.ts` and `pricing.ts` with tests.
- [ ] Step 1 (date and time picker, tickets) → reserve; step 2 (fixed fields); step 4; countdown; cancel; expiry in
      the alarm and lazily on read.
- [ ] Order page with token, ticket page with QR, print, `.ics`, copy/WhatsApp share, `/cek-pesanan`.
- [ ] Tests: no oversell across date capacity, ticket quantity, tiers; expired orders release units.

## 3. Payments

- [ ] Pengaturan penyelenggara: profile, Duitku (write-only key, Uji koneksi), default transfer instructions.
- [ ] Step 3 with Duitku: QRIS/POP, live status, expiry aligned with the reservation.
- [ ] Callback (`serverApi`): signature, exact amount, idempotent; late payment → completed or `needs_refund`;
      alarm status check for stale transactions.
- [ ] Transfer manual: instructions, hold period, "Saya sudah bayar", Tandai lunas.
- [ ] Pengaturan acara: Checkout and Pembayaran sections.

## 4. Orders and attendees

- [ ] Pesanan: toolbar and filters, table, order sheet (summary, items, attendees, answers, notes, timeline),
      Tandai lunas, Batalkan, Catat refund, ubah data, salin/WhatsApp link, CSV.
- [ ] Buat pesanan manual / Tambah peserta with capacity override.
- [ ] Peserta: table, attendee sheet, change ticket, cancel, CSV; buyer edits attendee names.

## 5. Check-in

- [ ] Daftar check-in (default list per event, dialog, copy link, access code, staff visibility).
- [ ] Check-in app: Pindai (camera, USB, result screen), Cari, Statistik, live counts, offline banner.

## 6. Dashboards and reports

- [ ] Organizer dashboard (KPIs with period comparison, upcoming events, recent orders, first-run card).
- [ ] Event dashboard KPIs, sales chart, recent activity; date page KPIs.
- [ ] Laporan (event and organizer) with CSV.

## 7. Questions, promo codes, taxes and fees, shared capacity

- [ ] Pertanyaan pendaftaran: two columns, attendee data mode, question sheet (follow-ups, eligibility, hidden),
      checkout preview, answers in orders, attendees, CSV, and in step 2.
- [ ] Kode promo (discount and unlock, per ticket or per order, `?promo=`), usage report.
- [ ] Pajak & biaya in pricing, receipts, and Tampilan harga.
- [ ] Kuota bersama (active/tracking only).

## 8. Page design and SEO

- [ ] Desain halaman (cover, accent, layout, sections, FAQ, gallery, desktop/phone preview).
- [ ] SEO section; organizer page design.

## Later (decide when needed)

Email (provider to choose; then confirmations, resend, messages to attendees, templates) · waitlist with expiring
offers · affiliate links (`?ref=`) · lineup and speaker profiles · embeddable widget · outgoing webhooks · Turnstile at
checkout · offline check-in.

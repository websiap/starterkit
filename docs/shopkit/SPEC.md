# Shopkit spec

An online store for one seller, built on this starter, for personal use. Its admin follows Berdu (berdu.id) closely,
so a seller who knows Berdu finds the same menus, terms, statuses, forms, and URL patterns. The buyer side does not
copy Berdu: it is clean, comfortable, and easy, especially on a phone.

Research: [research/berdu-notes.md](research/berdu-notes.md) (a trial store explored on 2026-12-12). Phases and
progress: [PLAN.md](PLAN.md). Where things stand: [HANDOFF.md](HANDOFF.md).

Unofficial: not affiliated with Berdu. Copy no code, markup, styles, images, or long text from it, and never use its
name or logo in the product. Menu labels, status names, field names, and template variable names are copied on
purpose, because they are what makes the move easy.

## Goals

1. A seller can run a small store end to end: products with variations, storefront, checkout, bank transfer with
   buyer confirmation, order handling (paid, packed, shipped with a tracking number), refunds and returns, customers,
   coupons, and reports.
2. A Berdu user feels at home: same menu tree, labels, statuses and status names, product price/stock rule model,
   invoice number formats, `{{ variable }}` names in templates, and admin URL shapes.
3. A Berdu user can move in: import its Excel files (products, prices, stock, weights, customers) and keep old checkout
   links working.
4. Runs on the Cloudflare Free plan with the starter's limits (one Durable Object `Db`, SQLite, R2 for images).

## Non-goals (for now)

Marketplace importers (Shopee, Tokopedia, Bukalapak, AliExpress, web scraping), courier online booking and pickup,
COD courier service, the drag-and-drop page builder, multi-language, multi-currency, Android app, SMS, WhatsApp API
bots, CS rotator, custom fonts/HTML injection, store-per-tenant SaaS, Berdu's paid-plan quotas.
Some return as later options (PLAN.md, "Later"). The Google Merchant feed was on this list until 2026-12-26, when the user
approved it: see "Paket A".

## Feasibility

| Berdu feature | Shopkit | Notes |
|---|---|---|
| Products, variations (up to 3 groups), price/stock/weight rules, harga coret, harga modal, grosir, SKU, stock tracking, visibility, SEO | Yes | Core. Same "first matching rule wins" model. |
| Digital products (delivery after payment) | Later | Physical products only in the core (decided 2026-12-12); the type field exists, Digital is hidden. |
| Categories, catalogs (manual or by condition), tags | Yes | |
| PO List (reseller groups list quantities first, pay later) | Yes, optional | See "PO List"; approved 2026-12-22, built in Phase 14. |
| Bundle, Pre Order (DP) | Later | Fits the rule model; after the core. |
| Multi Gudang | Later | Stock rows get a warehouse column from the start (one default warehouse). |
| Kelola Stok, Riwayat Stok | Yes | Every stock change writes a history row with a reason. |
| Checkout (guest or customer), dropshipper, coupon, notes | Yes | Own design, 3 steps on one page. |
| Region search to kecamatan + kode pos | Yes | Open dataset loaded into SQLite (see Shipping). |
| Courier rates for many couriers ("Kurir Indonesia") | Later | Needs a paid rate provider (e.g. Biteship). The core uses manual courier rates per region (decided 2026-12-12). |
| Custom courier (rates per region, "Dihitung oleh Staf"), Gratis Ongkir | Yes | |
| Online booking, pickup, live tracking, AWB print for JNE | Later / partly | Provider order API is possible later; a tracking link per courier is there ("Paket A", Lacak). |
| COD | Later | Only as "Bayar di Tempat" marked by staff (own delivery); no courier COD. |
| Bank transfer with kode unik, buyer "Konfirmasi Pembayaran" with proof, staff confirm | Yes | Core. |
| Payment gateway (Duitku/Midtrans/iPaymu) | Done (Duitku) | Pembayaran Online: Duitku's hosted page (QRIS, VA, e-wallet). |
| Automatic transfer check (cekmutasi) | Later | Option: a QRIS bridge like `usecase/qris-bridge`. |
| Order statuses (payment, shipping, stock, print), history, expiry, reminders | Yes | Same names. |
| Kirim Barang (all/partial), resi, Retur, Refund, refund requests from buyers | Yes | |
| Draft order (manual order by staff) | Yes | |
| Print invoice, packing slip, thermal | Yes | Print-styled HTML pages; template editor later. |
| Customers (login, guest, manual), segments, reseller groups and reseller prices | Yes | Segments later. |
| Diskon (7 types, conditions, coupon, limits, schedule) | Yes | |
| Email templates with variables, Riwayat Email | Yes | Through the starter's `mail` plugin (own SMTP). Section editor later; text/HTML with variables first. |
| WhatsApp templates | Yes | `wa.me` links filled from templates; no WhatsApp API. |
| Formulir Data, reseller signup form | Later | Simple form builder after the core. |
| Afiliasi, Saldo Pelanggan, Poin Loyalitas | Planned, optional | "Paket B" (draft, 2026-12-31). One balance and one program; no top-up. |
| Checkout Tertinggal, Order Custom Labels, Spesifikasi Produk | Yes | Phase 12. |
| Smart Notif | Later | |
| Laporan Penjualan, Laba, per-product report | Yes | Page View: a simple counter later. |
| Staff with granular permissions | Partly | All staff are starter admins at first (full access). Per-action permissions later. |
| Extra pages (Halaman Tambahan) | Yes | Markdown, at `/halaman/:slug`, linked in the footer. |
| Newsletter, Blog | Later | Blog as Markdown. |
| Import Excel in Berdu's format | Yes | |
| Export | Yes | Own CSV/XLSX; Berdu's export format is unknown (download did not work on the trial). |
| Rating & Review | Yes, optional | "Paket A". Berdu shows only a switch; the rules are our own. |
| Facebook Pixel, Tiktok Pixel, Google Analytic | Yes, optional | "Paket A". One id each, in the browser only. |
| Google Merchant (product feed), Google Webmaster (site verification), sitemap | Yes | "Paket A". The feed also serves Meta's and TikTok's catalogs. |
| Checkout Links | Yes | Made in Apps > Checkout Links ("Paket A"). |
| FB Conversion API | Later | Needs an access token and sends hashed buyer data. |
| Berdu public API import | Later | Needs the seller's Berdu app id/secret; optional. |
| Custom domain | Outside the app | Set in the Cloudflare dashboard. |

## Users and access

- **Staf** (staff): starter accounts with role `admin`. They use `/admin`. All have full access at first. The first
  account is the **Pemilik** (owner). Granular permissions are a later phase.
- **Pelanggan** (customer): stored by Shopkit, not as starter accounts. Types as in Berdu: **Bisa Login** (has a
  password), **Tamu** (made by a guest checkout), **Manual** (added by staff). A customer signs in on the storefront
  with email and password, with its own session cookie. Password hashing, attempt limits, and session hashing reuse
  `hashPassword`, `verifyPassword`, `reserveAttemptKeys`, and `sessionHash` from `src/features/auth/server.ts`.
- **Pembeli tamu** (guest buyer): no account; reaches an order through its invoice link (`/invoice/<number>?s=<secret>`).

`/app` redirects to `/admin`, and the account menu has no link to it; Koneksi MCP (`/app/mcp`) is in the admin sidebar. `home` and `notes` are disabled; Shopkit serves `/`, `/app`, and `/admin`.

## Admin (follows Berdu)

### Menu and URLs

Sidebar, in Berdu's order, with Berdu's labels (sub-items indented):

| Menu | Path |
|---|---|
| Home | `/admin` |
| Produk | `/admin/product/list` |
| · Produk, Kelola Stok, Kategori, Katalog, Impor | `/admin/product/list`, `/admin/inventory`, `/admin/product/category/list`, `/admin/product/catalog/list`, `/admin/product/import` |
| Order | `/admin/order/list` |
| · Order, Draft | `/admin/order/list?tab=active`, `/admin/order/draft/list` |
| PO List (only when the feature is on) | `/admin/po/list` |
| Diskon | `/admin/discount/list` |
| Pelanggan | `/admin/customers` |
| · Pelanggan, Reseller | `/admin/customers`, `/admin/reseller/list` |
| Laporan | `/admin/reports/sales` |
| · Penjualan, Riwayat Stok, Riwayat Email | `/admin/reports/sales`, `/admin/product/stock/all/all`, `/admin/email/history` |
| Tampilan | `/admin/design/overview` (store look, template texts) |
| Apps | `/admin/app/checkoutLinks` |
| · Checkout Links, Pelacakan, Google Merchant | `/admin/app/checkoutLinks`, `/admin/app/tracking`, `/admin/app/googleShopping` ("Paket A") |
| Pengaturan | `/admin/settings/general` |
| · General, Pembayaran, Pengiriman, Staf | `/admin/settings/general`, `/admin/payment/list`, `/admin/shipping/method/list`, `/admin/users` (starter) |

Record pages keep Berdu's shapes: `/admin/product/new`, `/admin/product/edit/:id`, `/admin/product/detail/:id`
(per-product report), `/admin/order/detail/:id`, `/admin/order/fullfill/:id` (sic, Berdu's spelling),
`/admin/order/return/:id`, `/admin/order/draft/new`, `/admin/order/draft/edit/:id`, `/admin/discount/new`,
`/admin/discount/edit/:id`, `/admin/customer/new`, `/admin/customer/:id/detail`, `/admin/customer/:id/edit`,
`/admin/reseller/new`. Ids in URLs are public codes: `P-xxxxx` products, `O-<order number>` orders, `D-<draft
number>` drafts, `C-xxxxx` customers. The starter's own admin pages (Pengguna, Pengaturan aplikasi, Cadangan, Logo)
stay where they are and appear under Pengaturan.

Screens use the starter's UI pieces (DataTable, FormPage, FormSheet, DetailDrawer, ConfirmDialog, PeriodPicker,
ReportTable, StatCard). Layout follows Berdu: list pages with a search bar, tabs, a sort select, and row links
(**Edit · Detail · Hapus**); form pages with the main form left and a side column right (Penyusunan: Tags, Catatan).

### Home

Today's and this week's sales, orders needing action (Bisa Dikonfirmasi, Belum Dikirim, Ingin Refund), low stock,
and a setup checklist on a new store (nama toko, rekening bank, ongkir, produk pertama).

### Produk

**List**: search, tabs Semua / Aktif / Tersembunyi, sort (Terbaru, Terlama, Nama, Harga), row with image, name, price
range, stock, and Edit · Detail · Duplikat · Hapus.

**Form** (tabs as in Berdu):

- **General**: Nama, Gambar (up to 10, reorder), Deskripsi (Markdown editor), Visibilitas (Tersembunyi /
  Hanya bisa diakses dengan link), Kategori, Tipe Produk (Fisik; Digital later), Tags; Harga, Harga Coret, Harga Modal
  (here when no rule varies, otherwise "Lihat tab Harga"); "Memiliki harga grosir"; Metode Pembayaran (all or
  chosen); Jumlah Minimal / Maksimal; SKU; Lacak stok, Stok Saat Ini, "Tetap bisa dibeli walau stok habis"; Berat (g
  or kg), Panjang, Lebar, Tinggi (berat volume shown); Metode Pengiriman (all or chosen); SEO (slug, generated and
  editable; hide from search; Judul; Meta Deskripsi).
- **Variasi**: up to 3 groups (name, ordered options), with Harga Bervariasi, Stok Bervariasi, Berat Bervariasi.
- **Harga**, **Stok**, **Berat**: ordered rules. Each rule picks, per group, one option or **Apa Saja**, then values
  (Harga: harga, harga coret, harga modal, jumlah minimal for grosir; Stok: SKU, stok; Berat: grams). "Kondisi teratas
  yang pertama kali sesuai adalah yang akan digunakan." A side panel shows the result for every combination
  ("Lihat seluruh kombinasi") and warns about combinations no rule covers.
- **Reseller**: the same price rules per reseller group (tab appears once a group exists).

**Detail** (`/admin/product/detail/:id`): sales over a period, by variation, by customer.

**Kelola Stok**: one row per stock rule (product, combination, SKU, stok) with **Tambah** (add) and **Setel** (set),
sorted Terendah / Terbanyak. **Riwayat Stok**: time, product, combination, reason (Checkout #, Draft ditetapkan #,
Retur order #, Staf edit produk, Impor), change, final stock.

**Kategori**: a flat ordered list (name, slug). **Katalog**: a named product set, manual or by conditions (Nama /
Harga / Tags / Kategori with Dimulai / Berakhir / Memuat / Tidak memuat), used by discounts and the storefront.

### Order

**List**: tabs Semua, Aktif, Belum Dikirim, Sudah Dipacking, Terkirim, Belum Dibayar, Terbayar, Telah direfund,
Berhasil, Gagal, Selesai; search by number, name, phone, email, resi; filters by status, method, and date. Row:
`#number - name`, quick actions (Kirim Barang, Tolak, Tandai Expired), total, payment and shipping badges, customer.
Bulk: print, mark packed.

**Statuses** (labels exactly as Berdu; stored as codes):

| Payment (`payment_status`) | Shipping (`shipping_status`) |
|---|---|
| `unpaid` Belum Dibayar | `unshipped` Belum Dikirim |
| `confirmable` Bisa Dikonfirmasi (buyer reported a transfer) | `packed` Sudah Dipacking |
| `processing` Sedang Diproses (gateway pending) | `partial` Terkirim Sebagian |
| `cod` Bayar di Tempat | `shipped` Semua Terkirim |
| `failed` Gagal | `delivered` Semua Sampai |
| `paid` Terbayar | `none` Tidak Perlu (digital or no shipping) |
| `rejected` Ditolak | `return_sent` Retur Dikirim |
| `cancelled` Dibatalkan | `return_received` Retur Diterima |
| `expired` Expired | |
| `refund_requested` Minta Refund (shown "Ingin Refund" in admin) | |
| `refunded` Telah direfund | |
| `refund_rejected` Refund Ditolak | |
| `awaiting_shipping_cost` Menunggu Ongkir (courier "Dihitung oleh Staf") | |

Also `stock_status` (Telah Dikurangi / Belum Dikurangi) and print marks (Invoice, Packing Slip, Thermal).

List tabs map to statuses: **Aktif** = not failed/rejected/cancelled/expired/refunded and not finished; **Berhasil**
= paid or Refund Ditolak, and shipped/delivered or none; **Gagal** = failed, rejected, cancelled, expired; **Selesai** = delivered or
((paid or Refund Ditolak) and none). Refund Ditolak is also treated like Terbayar for digital product delivery, downloads, and resends.

**Detail** (`/admin/order/detail/:id`): items with variation, price, qty, total; discounts; ongkir; kode unik;
total; tab **Laba** ((harga − modal) × qty − diskon). Side column: Waktu Order, Link Invoice (copy), Catatan
pembeli, Pelanggan (with reseller group), Dropshipper, Alamat (edit), Expiry, tags and staff notes, **Riwayat**
(timeline with staff names). Actions by state, as in Berdu:

- Payment: **Tandai Terbayar** (confirm dialog), **Konfirmasi Pembayaran** (when Bisa Dikonfirmasi: shows the
  buyer's transfer report; options Kirim Email), **Tandai Expired**, **Tolak Order** (reason), **Ubah Metode**,
  **Ubah Total**.
- Shipping: **Telah Dipacking**, **Kirim Barang** (`/admin/order/fullfill/:id`: Kirim Semua / Sebagian per item,
  Kurir, Nomor Resi, Kirim Email), **Ubah Nomor Resi**, **Batalkan Pengiriman**, **Tandai Sampai**, **Retur Barang**
  (`/admin/order/return/:id`: Semua / Sebagian, kurir, resi, catatan → Retur Dikirim; then **Retur Diterima** with
  "Kembalikan Stok"). Orders with status Terbayar, Refund Ditolak, or Bayar di Tempat may be packed and sent (and appear
  in Belum Dikirim and Home's Belum Dikirim count); Minta Refund, Telah direfund, and unpaid orders cannot.
- Refund: **Refund Order** (Nilai: Total / Total Dikurangi Ongkir / Nilai Khusus; alasan; Kirim Email) and **Batalkan
  Refund**; on a buyer request **Refund Order** or **Tolak Refund** (alasan, Kirim Email). Refund never restores
  stock (Berdu's rule); returns do, when ticked.
- Stock: **Kurangi Stok** / **Kembalikan Stok** when the state allows.
- Other: **Edit Order** (items, qty, prices, address, shipping) while unpaid, **Duplikat** (as a draft), **Print**
  (Invoice, Packing Slip, Thermal).

**Draft** (`/admin/order/draft/new`): product search with a variation dialog, qty, price override; Jadwal (Expired
Setelah, Tanggal Order); Pelanggan (from the list or typed); Alamat (customer's, or typed; Perlu Dikirim); Berat
(auto or custom); Metode Pengiriman with the computed rates, Gratis Ongkir, or a typed rate; Metode Pembayaran; Dropshipper;
tags, notes. **Buat Draft** saves; **Tetapkan Order** (dialog: email, phone, total, Kurangi stok, Kirim email) turns
it into an order with the next order number. Draft numbers `DR<yymmdd><nn>`.

**Expiry**: unpaid orders expire after the setting (default 14 days), with a warning email before (default 7 days)
and an optional unpaid reminder. Expiry runs in the Durable Object `alarm`; an expired order restores stock if it
was taken.

### Diskon

Types: Potongan Harga, % Diskon Produk, Potongan Harga per Produk, Dapat produk gratis, Gratis Ongkir, Potongan
Ongkir, % Ongkir. Conditions (Batasi dengan Kondisi): Total Pembelian (min), Pelanggan Terpilih (customers, reseller
groups), Produk Terpilih (products, catalogs, categories), Metode Pembayaran, Kuantitas (min). Jadwal (start, end or
none), Kode Kupon (empty = automatic), Penggunaan Maksimal, Maksimal per Pelanggan, tags, notes. At checkout the
buyer types a code or picks from matching coupons; automatic discounts apply by themselves. One coupon per order;
automatic discounts stack with it unless a discount says otherwise.

### Pelanggan

List with tabs Semua / Bisa Login / Tamu / Manual; detail with Ringkasan (contact, type, total belanja, reseller
group, tags, first-session source), Order, Laporan; actions **Login Sebagai Pelanggan** (opens the storefront signed
in as the customer, logged in history), **Ubah Password**. Form: Nama Depan, Nama Belakang, Email (unique when set),
Telepon, Berlangganan Newsletter, Alamat (several), Tipe, Grup Reseller, tags, notes.

**Reseller**: groups (name, notes). Members see the group's reseller price rules on the storefront and at
checkout. A customer joins a group through staff; a signup form is later (Formulir Data).

### Laporan

**Penjualan**: period picker; Data: Produk dikurangi Diskon / Harga Total / Laba dikurangi Diskon / Jumlah Order;
filters payment status, shipping status, method; chart and breakdowns by product, variation, customer, province.
**Riwayat Stok**, **Riwayat Email** (recipient, subject, status Terkirim / Gagal / Menunggu, time).
CSV export of orders, products, customers.

### Pengaturan

**General** (as Berdu): Nama Toko, Email asal pengiriman (sender name; the address comes from SMTP), Zona Waktu
(default Asia/Jakarta), store address (region search, Alamat, Kode Pos, Telepon) used as shipping origin.
Pengaturan Produk: Setelah stok habis: Pertahankan / Sembunyikan produk (the old default "Tetap bisa dibeli walau stok habis" checkbox was removed in 0.3.1 because it had no effect; each product keeps its own setting and new products start with it off). Manajemen Order: **Kurangi stok ketika** Checkout / Konfirmasi Pembayaran (oleh Pembeli) / Konfirmasi
Pembayaran (oleh Staf Admin) / Pengiriman Order; Expired Setelah (2 jam … 30 hari, or never); Peringatan Expired.
Nomor Invoice: Prefix, Format (`YYMMDD000001`, `YYMMDD0001`, `YYMM0001`, `MMDD0001`, `YY0001`, `MM0001`, `0001`, `1`),
Nomor mulai. Order Belum Dibayar: Kirim Pengingat (after N hours/days, or never).

**Pembayaran**: methods list with Edit · Hapus.
- **Bank Transfer (Manual)**: several accounts (bank, nama, nomor), Instruksi, **Kode Unik** (Penambahan /
  Pengurangan, max value; unique among unpaid orders).
- **Bayar di Tempat** (own delivery or pickup): on/off, note.
- Biaya Prosesing per method (flat or %) later.

**Pengiriman**:
- Weight rounding (setting).
- **Kurir Indonesia (Penghitungan Otomatis)**: later (provider API).
- **Custom courier** (core): Nama, Tarif (Dihitung di Checkout / Dihitung oleh Staf), rates per region (all Indonesia,
  province, city, or kecamatan; per kg or flat), Gambar, Catatan shown at checkout, Tersembunyi.
- **Ambil di Toko** (pickup): on/off, address note.
- Gratis ongkir comes from Diskon.

### Tampilan

Store look without a page builder: logo and favicon (the starter's `brand` plugin), primary color, banner images with
links, homepage sections in a fixed order that can be switched on and off (banner, featured catalog, categories,
newest products, about text), footer text and links, social links, contact numbers. **Template Email** and **Template
WhatsApp** live here too (see Notifications).

## Storefront (own design)

Server-rendered pages (Hono JSX) for speed and SEO; one small React entry for the interactive parts (variation
picker, cart, checkout, account), following `usecase/event`'s site entry. Mobile first: large tap targets, sticky
"Tambah ke Keranjang" and cart bar, no clutter.

| Path | Page |
|---|---|
| `/` | Home sections (Tampilan) |
| `/produk` | All products: category filter, search, sort (Terbaru, Harga Terendah, Harga Tertinggi) |
| `/kategori/:slug`, `/katalog/:slug` | Filtered lists |
| `/produk/:slug` | Gallery, name, price (range until a combination is chosen, reseller price when signed in as reseller), harga coret, variation buttons (sold-out options disabled), qty, stock note, description, **Beli Sekarang** / **Tambah ke Keranjang** |
| `/keranjang` | Cart (kept in the browser; the server re-prices) |
| `/checkout` | One page, three steps: Data Pembeli → Pengiriman → Pembayaran |
| `/invoice/:number?s=` | Order status, items, totals, payment instructions, actions |
| `/konfirmasi` | Standalone payment confirmation (order number + email or phone) |
| `/akun`, `/akun/masuk`, `/akun/daftar`, `/akun/lupa-password` | Customer area: profile, addresses, orders, password |
| `/checkout/new?p[0][id]=…` | Berdu checkout-link format, turned into a filled cart (migration) |
| `/product/:slug` | Redirect to `/produk/:slug` (old Berdu links) |
| `/produk/:slug/ulasan` | Every shown review of a product ("Paket A") |
| `/terima-kasih` | After payment, only when tracking may run ("Paket A") |
| `/sitemap.xml`, `/robots.txt`, `/feed/:token.xml` | For search engines and product catalogs ("Paket A") |

**Checkout**:
1. **Data Pembeli**: email (or signed-in customer, prefilled), Nama, Telepon (WhatsApp), region search "Kecamatan,
   Kota, Provinsi" (fuzzy, from 3 letters), Alamat, Kode Pos (select filled from the kecamatan, with "Tidak tahu"),
   saved addresses for customers, "Kirim sebagai dropshipper" (nama, telepon), Catatan, newsletter tick. Above the
   button: what Checkout Tertinggal keeps, for how long (30 days, removed by the alarm), and why. While the store
   cannot send goods (no region data or no courier), checkout says so instead of showing the form.
2. **Pengiriman**: courier options from the manual rates, with price and note; "Ambil di Toko" when on; "Ongkir
   dihitung oleh staf" when that courier is chosen (the order waits in Menunggu Ongkir).
3. **Pembayaran**: bank transfer accounts; Bayar di Tempat when on.
Side summary (bottom sheet on mobile): items with qty steppers, kode kupon with matching coupons, subtotal, diskon,
ongkir, kode unik, total. **Buat Pesanan** re-checks stock, prices, discounts, and rates on the server in one write.

**Invoice page**: status badge, "Bayar sebelum …", amount with kode unik and copy buttons, bank accounts,
**Konfirmasi Pembayaran** (form: tanggal, rekening tujuan, bank asal, nama pemilik rekening, jumlah, bukti transfer
optional image), **Batalkan Pesanan** while unpaid, **Minta Refund** after payment (alasan), tracking number with a
courier tracking link once shipped (the link: "Paket A"), WhatsApp button to the store.

## PO List (optional)

Approved by the user on 2026-12-22. The illustrated version (diagrams, screens, report mockups) is the user's private
page https://claude.ai/artifact/VGrP44eKkbSPq3L4ptwctx; this section is what the build follows. Modelled on a
publisher's partner guide: reseller groups fill in quantities, the store prints, and partners pay when the goods are
nearly ready. It sits beside Pre Order (paid in full up front); neither needs the other.

**Optional.** Setting `shopkit.poList`, default off, a Fitur box on Pengaturan > General. Off: no menu, `/akun/po` and
`/po` answer 404, the API refuses, data stays. It cannot be turned off while a period is open, closed, or in payment.
Orders already made from a list stay normal orders.

**Phases.** Draft → (Terjadwal) → Pengisian dibuka → Pengisian ditutup → Masa bayar → Selesai, or Dibatalkan with a reason before
payment opens. Open and closed follow from the times, checked at every request, so closing needs no job. Staff open
payment by hand (printing may slip) and confirm the deadline then. A draft may be incomplete and can be deleted;
publishing needs groups, products, times, and planned payment dates.

**What may change.** Open: products and groups only join, quotas and the closing time may move, the opening and the
reduction limit stay. Closed: only the name, planned dates, visibility, and grace days.

**Wording (user, 2026-12-22).** What a partner fills in is a "List Komitmen": a commitment to buy. The page says so above the
products and again before saving. The feature and menu keep the name PO List; "order" is only what checkout makes.

**Filling in.** Only signed-in customers in a chosen group. Partners only add; quota and the maximum per partner hold,
in one write. Staff reduce, with a reason, up to `reducePercent` (default 20%, rounded down) of the partner's highest
total. Every change is recorded: who, when, from, to. Nobody changes a closed list. A partner moved to another group
keeps their list. When the quota or maximum is reached, a partner may say how many more they need: feedback only.

**Visible to.** Per period: only the chosen groups (default), or every visitor of the store. The second adds a box on
the home page and `/po/:code` while the list is open: products, normal prices, schedule, and an invitation to
`/daftar-reseller` (hidden while signup is closed). It never shows group prices, quotas, or quantities.

**Paying.** From the list at `/akun/po/:code/bayar`, in one or several orders (each its own address), with the price and
discounts of that moment (wholesale prices go by the whole commitment, not by one order's quantity; discounts with a
minimum look at each order). Staff may change such an order's address and prices, not its goods. Not mixed with the cart; no Bayar di Tempat; the shop's stock does not move. A cancelled,
rejected, or expired order gives its quantity back to the list; a refunded one does not. After the deadline checkout is
closed, except for partners staff give an extension. After `graceDays` (default 5) an unpaid partner is marked "Bisa
ditindak"; staff choose: note a warning, move or remove them from the group. Nothing is cut automatically. If printing
fails staff cancel a product (not the last one) or the period; its unpaid orders are rejected, and paid ones are refunded
first. A paid order that also holds other products stays Terbayar (user, 2026-12-22): staff note the refund of that product
only, it is not shipped, and it leaves the sales reports. Cancelling waits while a payment is being checked. Selesai needs
every order of the period settled, closes checkout also for extended partners, and cannot be undone.

**Emails.** List Dikunci (everyone with a list, when it closes), Pembayaran Dibuka (who owes something; not again when the
deadline moves), Pengingat Bayar (3 days and 1 day before, 08.00 store time, unpaid only), PO Dibatalkan (a product or the
period, who filled it in). A partner with an extension is reminded for their own deadline, a moved deadline gets its own
reminders, and one whose time is already past is left out. Opening a period is not mailed.

**Reports.** `/admin/po/report` compares finished periods (paid share, revenue, partners; filters period, group,
product); `/admin/po/report/:code` is one period (products, groups, when it filled and was paid, what needs attention by
fixed rules, no predictions). Paid share = pieces in paid, not refunded orders over the quantity when the list closed;
products the store cancelled do not count. Paid through an extension is late. Profit only with `product.cost`, and
"belum lengkap" when a cost is missing. Results are stored when a period finishes and updated by a later refund.
A period is dated by the day its list closed. "Diskon" is measured from the normal price at closing. The period report also
shows a running period, marked "Sementara"; comparisons leave it out, and note when fewer than three periods are finished.
"Perlu diperhatikan": demand held back by the maximum while quota remains, a partner who left pieces unpaid in more than one
period, and pieces nobody paid for. Therefore from the first period on: the partner's group and estimated price at closing, and unmet demand, are recorded.

**Permissions.** `po.view`, `po.manage` (create, publish, open payment, cancel), `po.lists` (a
partner's list, extensions, and actions), and `po.report` (Lihat laporan PO; the file also needs `data.export`). Moving a customer to a group still needs `customer.edit`; export `data.export`.

**Data.** `shopkit_po_periods`, `_po_items` (product, quota, maximum), `_po_entries` (partner, product, combination,
quantity), `_po_events`, `_po_members` (highest total, group at closing, extension, action), `_po_results`, and
`shopkit_order_items.po_entry_id`. What is left of a list is computed from orders that stand, never stored.

**Not included:** automatic tiers, points (planned in "Paket B"), DP, automatic discount cuts, retail price (HET) checks, deactivation after six
months without orders.

**Acceptance.**
1. Off: no menu, page, or API of PO List works, and the store behaves as before.
2. Guests and customers outside the groups cannot fill in a period, nor see it unless it is shown in the store.
3. The store's PO page never holds group prices, quotas, or quantities, and is gone once the list closes.
4. Two partners take the same last quota: one succeeds.
5. A list of 50 can be reduced by 10; the 11th is refused.
6. Filling in one second after closing is refused, even from an open page.
7. A list of 50 is paid in two orders to two addresses, and never beyond 50.
8. An expired order from a list gives its quantity back; the shop's stock never moves.
9. A reminder goes once each, only to partners who have not paid in full.
10. An unpaid partner is marked after the grace days; their discount stays until staff act.
11. Staff without a permission are refused by the server; profit is absent from their page, export, and API.
12. A backup restored brings back periods, lists, history, and results.
13. A period's report equals its paid orders and changes after a refund; a partner moved after closing counts in the old group.
14. Unmet demand changes no list, quota, or bill.

## Paket A: promosi dan kepercayaan

Status: **approved by the user on 2026-12-27**, with every recommendation; the answers are under "Decisions". What is built so
far is in PLAN.md, Phase 15.

Reused: the review rules and SQL of `usecase/kioslink` (`review.ts`, `reviews.ts`), its Meta Pixel and GA4 code with the
consent bar and `/terima-kasih` (`tracking.ts`, `site/lacak.ts`), the TikTok tag of `usecase/donations` (commit `d3d878b177`,
`public/tracking-tags.ts`), sitemap and robots of `usecase/urunjawab`, the XML escaping and RSS of `usecase/blog`, and
Shopkit's own `AddProduct` picker, `parseCheckoutLink`, and `reserveAttemptKeys`. `main` has none of these.

### Rating & Review (Ulasan)

Berdu shows only an "Aktif" switch, so these rules are ours.

**Optional.** Setting `shopkit.reviews`, default off, a Fitur box "Rating & Review" on Pengaturan > General. Off: no stars, no
section, no form, no admin tab, `/produk/:slug/ulasan` answers 404, and the API refuses. Nothing is deleted.

**Who.** Whoever holds the order's invoice link (number and secret), for a product in that order. That covers guests, who
are most buyers, and signed-in customers, whose order list opens the same page. The form is on the invoice page, section
**Beri Ulasan** (`#ulasan`), one row per product. Products from a bundle or a PO List order count like any other.

**When.** The form opens when the goods have had time to arrive:

| Order | Opens |
|---|---|
| Terbayar or Refund Ditolak, Semua Sampai | At once |
| Terbayar or Refund Ditolak, Semua Terkirim | 3 days after the last shipment (many stores never press Tandai Sampai) |
| Terbayar or Refund Ditolak, shipping Tidak Perlu (digital) | At once |
| Bayar di Tempat, Semua Sampai | At once |
| Anything else: unpaid, partly shipped, refund requested or done, returned, cancelled | Closed |

A product the store refunded alone, or that is hidden or deleted, has no form. A review written before that stays, and can
still be changed or deleted. There is no last day.

**What.** 1 to 5 stars, text (optional, up to 1,000 characters), and a display name (up to 40; prefilled with the buyer's
first name) or **Sembunyikan nama**, shown as "Pembeli". **One review per order and product.** Not per email: a guest may type
any email at checkout, and would then change someone else's review. A buyer who orders again may review again. The buyer
may change or delete a review at any time. Saving is limited to 20 per visitor in 15 minutes.

**No photos in this version.** They need public uploads from people without an account, checking by staff before anyone
sees them, and R2 space the store pays for. The table leaves room for them.

**Moderation.** A review shows at once. Staff cannot write, change, or delete one. They can:

- **Sembunyikan**, with a reason: Kata kasar, Data pribadi, Spam atau promosi, Bukan tentang produk. There is no reason for a low
  rating, and the form says so: "Rating rendah saja bukan alasan untuk menyembunyikan." Who hid it, when, and why stay with it.
- **Tampilkan** again.
- **Balas**: one public reply, up to 500 characters, which can be changed or removed.

A hidden review stays hidden when the buyer changes it. When the buyer deletes a review, it is really gone; of a hidden one an empty
row stays, so a new one for that order and product starts hidden too. The buyer is told on the invoice page: "Ulasanmu
disembunyikan toko."

**Where ratings show.**

- Product cards (home, lists, categories, catalogs): star, average with one decimal, and number, once there is one.
- Product page, once there is one: average and number under the name, and a section **Ulasan** with the 5 newest and their replies.
- `/produk/:slug/ulasan`: all, 20 per page, newest first, `noindex`.
- Search engines: the product page carries `Product` data (JSON-LD, also with the feature off: name, images, price range, and the rating when at least one
  review shows). The numbers equal those on the page.
- Not on bundles, in the cart, or in the Google feed (Google takes ratings through a separate program).

The average and number count shown reviews only. Text is plain: HTML shows as typed, links are not clickable. No public
page or API holds the buyer's email, phone, order number, or secret.

**Admin.** Produk gets a tab **Ulasan** (`/admin/product/review`): newest first, tabs Semua / Tampil / Disembunyikan, filter by
stars and product. A row shows product, stars, text, display name, and order number, and for a hidden one who, when, and why. Staff
with only `review.view` get the menu Produk with this one tab, and no buttons.

**Asking for a review.** The variable `{{ review_link }}` (Berdu's name; the invoice page at `#ulasan`) in order emails and
WhatsApp templates, and one new WhatsApp template "Minta Ulasan". Staff send it by hand; no automatic email yet. With the
feature off the variable is empty and not offered, and WhatsApp templates that use it are left out of the lists.

Errors: "Pilih 1 sampai 5 bintang.", "Ulasan maksimal 1.000 karakter.", "Nama tampilan maksimal 40 karakter.", "Balasan maksimal
500 karakter.", "Pilih alasan menyembunyikan.", "Pesanan ini belum bisa diulas.", "Terlalu banyak percobaan. Coba lagi nanti."

**Data.** `shopkit_reviews` (product, order, rating, body, name, reply, replied_at, hidden_reason, hidden_by, hidden_at, deleted_at,
created_at, updated_at; order and product unique together; an index on product, shown, id). `shopkit_products.review_count` and
`review_sum`, changed in the same write as the review. A duplicated product starts at 0.

### Pelacakan (Facebook Pixel, Tiktok Pixel, Google Analytic)

`/admin/app/tracking`: **Facebook Pixel ID**, **Tiktok Pixel ID**, **Google Analytics ID**, one each. Ids only, never a script. All
empty (default): pages are what they are today. Errors: "Facebook Pixel ID hanya angka, 6 sampai 20 digit.", "Tiktok Pixel ID hanya
huruf besar dan angka, 10 sampai 32 karakter.", "Gunakan ID berformat G-XXXXXXXXXX."

**Consent**, as in kioslink. **Kapan pelacakan dimulai**: "Tanya pengunjung dulu" (default) requests nothing from Meta, TikTok, or
Google before the visitor agrees; "Langsung" loads the tags at once. In the first mode a bar names the services in use, with
two equal buttons, **Izinkan** and **Tolak**. It is a strip between the header and the page, not fixed over it, so it covers no
buy or checkout button. The choice stays in that browser for 180 days. "Pengaturan privasi" in the footer
changes it; withdrawing also removes the services' cookies. A refusal holds in both modes. The shop works the same.

**Events.**

| Moment | Meta | TikTok | GA4 |
|---|---|---|---|
| A page with tags opens | `PageView` | page view | `page_view` |
| Product or bundle page (a bundle is one item, under its own code) | `ViewContent` | `ViewContent` | `view_item` |
| Search on `/produk` | `Search` | `Search` | `search` |
| Tambah ke Keranjang, Beli Sekarang | `AddToCart` | `AddToCart` | `add_to_cart` |
| Checkout opens with items | `InitiateCheckout` | `InitiateCheckout` | `begin_checkout` |
| Buat Pesanan succeeded | `AddPaymentInfo` | `AddPaymentInfo` | `add_payment_info` |
| Purchase counts (below) | `Purchase` | `Purchase` | `purchase` |

TikTok's names are from its help article "Standard Events and Parameters" (read 2026-12-27): it is `Purchase`, not the older
`CompletePayment`. A visitor who agrees while looking at a page still sends what that page shows; what they did before is not sent.
A product is named by the feed's `id`; before a variation is chosen by its code alone, as `product_group`.

Sent with it: product code and name, quantity, price, total, `IDR`, the search words, and an event id. Never the email, name,
phone, address, note, coupon, order number, or secret. Meta's automatic button data and Google's ad signals are off. The help
text asks the seller to leave "automatic advanced matching" off at Meta and TikTok.

**Checkout's tags run in an empty frame** (`/checkout/pelacakan`), not beside the form. The tags read more than they are told:
TikTok's (seen in version 2.2.1, "Enhanced Data Postback", on by default, and only the seller can turn it off at TikTok) sends the text of every
button that is clicked, and a saved address on Checkout is a button with the buyer's name and street. In the frame there is
nothing to read. So these services show Checkout under the frame's address, with its campaign (`utm_*`, `fbclid`, ...).

Berdu also sends Lead for a new account; Shopkit does not, because account pages run no tags.

**When a Purchase counts.** At the first of these, as Berdu does with the buyer's first payment confirmation:

- Bank transfer: the buyer sent **Konfirmasi Pembayaran**, or staff marked the order Terbayar.
- Pembayaran Online: the order is Terbayar.
- Bayar di Tempat: the order is made.

In short: the order is Bisa Dikonfirmasi, Terbayar, or Bayar di Tempat when the buyer has its invoice page open. Waiting for staff to
confirm would lose most transfers, since the buyer has left by then. The value is the order's total. A later rejection or
refund does not take it back. So these numbers never equal Laporan Penjualan, which stays the true count; the page says so.

**Once per order.** The invoice page asks the server to count the order; the Durable Object marks it (`shopkit_orders.tracked_at`:
null until then, 0 for never) and answers what to send only the first time, whatever the browser or device. If that one browser then blocks the tag, the
purchase is lost rather than counted twice. Not counted: orders from staff drafts, orders older than 30 days, and every order
made before this feature: 0 is the column's default, and only checkout writes null. A browser signed in as staff never counts one
either: staff open buyers' invoices, and would take the buyer's purchase.
Nothing is asked, and nothing marked, when tracking is not allowed in that browser.

**Where tags run.** `/`, `/produk`, product, review, category, catalog, and bundle pages, `/halaman/:slug`, `/keranjang`, `/checkout`,
and `/terima-kasih`. Never on `/invoice/…`, `/akun/…`, `/konfirmasi`, `/checkout/pulihkan/…`, `/daftar-reseller`, or `/admin`:

- The invoice's address holds the order's secret, and all three tags send the page's address. So the invoice page opens
  `/terima-kasih` once, with a **Kembali ke pesanan** button; the amount and items go through `sessionStorage`, not the address.
  The purchase's event id is random, and the same at all three.
- Every storefront page without tags sends `Referrer-Policy: strict-origin`, or the next page's tag would read the secret (or a
  reset or recovery link) as the page the visitor came from.
- `storePage` runs tags only for a page that says `tags`, and `tracking.test.ts` holds the list.

### Sitemap and robots

- `/sitemap.xml`: home, `/produk`, products, categories and catalogs with at least one product, bundles, `/paket` when there is one, and
  public Halaman Tambahan. Products, bundles, and pages have their last change. Left out: hidden, link-only, and archived products,
  those with "hide from search" or without a price, sold-out ones while the store hides them, PO List pages, reviews pages, and
  searches. At most 50,000 addresses, the limit of the format.
- `/robots.txt`: names the sitemap and keeps `/admin`, `/api/`, `/akun`, `/checkout`, `/invoice/`, and `/keranjang` out. `/feed/` stays open: Google Merchant asks
  not to block the feed's folder (sources in PLAN's log, 15i). The feed itself answers `X-Robots-Tag: noindex`.
- Always on; no setting. Addresses come from the request, so a store on two domains answers each with its own.

### Google Merchant (product feed)

`/admin/app/googleShopping`: **Aktif** (default off), the feed's address with **Copy Teks**, **Buat alamat baru**, how many items it
holds, which products are left out and why, and **Kode verifikasi Google** (the site verification Merchant Center asks for,
Berdu's Google Webmaster; a `<meta>` on the home page).

**Address.** `/feed/<32 random characters>.xml`. Berdu protects its feed with a password; an address nobody can guess does the
same and fits in one field at Google, Meta, and TikTok. Off or a wrong address answers 404 before any product is read. The address
is made the first time the feed is turned on, stays while it is off, and is kept in no shared cache (`no-store`).

**Contents.** RSS 2.0 with Google's `g:` fields, which Meta's catalog also reads. One item per combination that has a price:

| Field | Value |
|---|---|
| `id` | `P-7gFhC` without variations, `P-7gFhC-2-5` with (the option ids); the same ids the tracking events send |
| `item_group_id` | `P-7gFhC`, only with variations |
| `title` | Product name, with variations also "· L, Hitam"; at most 150 characters |
| `description` | The description as plain text, or the name when empty; at most 1,000 characters (Google allows 5,000 but shows the first 160 to 500; longer ones made the file 13 MB) |
| `link` | `/produk/:slug`, with variations `?v=0:2,1:5` (the notation of checkout links), which opens with that combination chosen |
| `image_link`, `additional_image_link` | The first image, then the others |
| `price`, `sale_price` | Harga coret and price, or only the price. With Jumlah Minimal above 1: the total for that quantity |
| `availability` | See below |
| `color`, `size` | From a group named Warna or Ukuran |
| `product_type`, `condition`, `identifier_exists` | Category name, `new`, `no` (Shopkit has no brand or GTIN fields) |

- **Hidden products never appear**: Tersembunyi, link-only, archived, and "hide from search" are left out. So are digital products,
  bundles, products without an image or price, and Pre Order products without a coming date (Google wants a date for them).
- **Availability**: `in_stock` when a buyer can order the combination, also when "Tetap bisa dibeli walau stok habis" allows it;
  `out_of_stock` when not; `preorder` with its date for a Pre Order with a Perkiraan siap ahead. A sold-out product leaves the feed
  only when the store hides sold-out products.
- **Never in it**: reseller prices, cost prices, stock counts, SKUs, tags, and staff notes.
- The product page answers a `?v=` address with that combination's price already in the HTML, because Google compares the two.
- A Pre Order whose date has passed counts as one without a coming date. A price of 0 counts as no price. A combination whose stock
  is below the Jumlah Minimal is `out_of_stock`: nobody can order it.
- The product page shows "Minimal beli 3: Rp150.000" for a Jumlah Minimal above 1, and its structured data (schema.org) has the
  same price and availability as the feed. An address with a combination that does not exist opens the plain page.
- At most 2,000 items, the newest products first; the page says when some are left out. Measured (PLAN's log, 15i).

### Checkout Links

`/admin/app/checkoutLinks`, the first page of the menu Apps. The page: add products with variation and quantity (up to 50 lines, 1,000
each; the same combination again raises its quantity), a coupon code, the link, **Copy Teks**, and **Buka**. The link is made in the
browser in Berdu's format (`buildCheckoutLink`, read back by `parseCheckoutLink`), with its brackets encoded so chat apps keep it
whole. Nothing is stored, and there is no list of earlier links, like Berdu.

- Each line is checked by the cart's own rules (`priceCart`) and warns when a buyer would meet a problem: hidden, sold out, less stock than
  the quantity, or below Jumlah Minimal. A warning does not stop the link.
- A coupon that is unknown, off, not started, ended, or used up is named as such. Staff without Lihat diskon read that it is not
  checked. The page always says that deleting a product or variation breaks the link, and that bundles cannot be in one
  (Berdu's format has no place for them).
- `/checkout/new` keeps `utm_*`, `gclid`, `fbclid`, and `ttclid` in the address when it opens Checkout, and nothing else of the link.

### Tracking link per courier (Lacak)

- **Known couriers** by name: JNE, J&T, SiCepat, AnterAja, Pos Indonesia, TIKI, Ninja, Lion Parcel, SPX, ID Express, Wahana. The shipment's
  courier text decides, by how it begins ("JNE REG" is JNE; "J&T Cargo" is another company and is not known). The list is one
  pure file, `tracking-link.ts`.
- **Only proved addresses hold the number.** On 2026-12-27 each courier's own site was opened with a made-up number. Eight read it from
  the address: J&T, AnterAja, Pos Indonesia, TIKI, Ninja, Lion Parcel, SPX, and ID Express. J&T then asks for the last digits of the
  phone number, and AnterAja, Lion Parcel, TIKI, and Pos show the number filled in, with their own button or check. JNE,
  SiCepat, and Wahana do not: Lacak opens their tracking page and copies the number, and the invoice page says to paste it.
- **Own couriers**: a field **Alamat lacak** on the courier form, for example `https://contoh.id/lacak?resi={{ tracking_code }}`, at most 300
  characters. It wins over the known list for shipments whose courier text is that courier's name (capitals and extra spaces do
  not matter). Without `{{ tracking_code }}` in it, Lacak copies the number as above. Error: "Alamat lacak harus diawali https://."
- An unknown courier without an address, and a shipment without a resi, have no Lacak.
- **Lacak** appears beside each resi on the invoice page, and in the order detail for shipments and returns. `{{ tracking_link }}`
  is the link of the newest shipment, as `{{ tracking_code }}` is its number; the default "Order Dikirim" email has it on the line
  under the number. Templates staff saved, and the WhatsApp template Info Pengiriman, are not changed.
- The link opens in a new tab without a referrer: the invoice's address must not reach the courier.

### Access for limited staff

New permissions; nobody limited gets them by itself. Routes without a rule stay refused.

| Permission | Allows |
|---|---|
| `review.view` Lihat ulasan | The Ulasan tab, with order numbers |
| `review.moderate` Sembunyikan dan balas ulasan | Hide, show, reply; includes `review.view` |
| `settings.marketing` Pelacakan dan Google Merchant | Both pages; the feed's address is shown only here |

Existing ones cover the rest: Checkout Links needs `product.view`, Alamat lacak `settings.shipping`, the switch for reviews
`settings.general`. Whoever may see an order sees its Lacak link.

### Cost and caching (Free Plan)

Rows for a store with 500 products, 3 images and 4 combinations each. Limits: 5,000,000 rows read and 100,000 written a day.

| What | Cache | Rows |
|---|---|---|
| Stars on cards | The storefront cache of today | 0 more: number and sum are on the product's row, never counted for a visit |
| Product page | Same, and 60 seconds in the browser | Up to 6 more when it is rebuilt |
| `/produk/:slug/ulasan` | First page in Durable Object memory; 60 seconds in the browser | At most 21 reviews per page, by the last id, not `OFFSET` |
| Saving a review | It changes the stars on the cached cards and drops only that product's own pages, not the whole cache (`refreshStars`) | About 6 written |
| Tracking | Ids are in the HTML, the same for everyone, so pages stay publicly cached | 0; per counted order 1 written, 1 request, and the page `/terima-kasih` |
| `/sitemap.xml` | 1 hour in the browser, in the Worker's memory, and in the Durable Object's | Measured: 517 per rebuild with 500 products, and about 500 more for each automatic catalog |
| `/robots.txt` | 1 hour in the browser | 0 |
| The feed | Durable Object memory, up to 1 hour | Measured: 12,026 per rebuild with 500 products and 2,000 items |
| Checkout Links, Lacak | | 0 for links; the few courier rows for Lacak |

- The sitemap and feed have their own cache. A write to products, categories, catalogs, bundles, pages, or settings clears it. **An
  order does not** (`NON_DISCOVERY_WRITES` in `cache.ts` lists such writes; one not listed clears it), so stock in the feed may be
  an hour old; catalogs fetch it about once a day. The Worker's copy of the sitemap is not cleared by a write: a new product is
  in it within an hour, or two when a browser or crawler also kept its copy.
- Memory is lost when the Durable Object sleeps. Three services fetching the feed every hour, always rebuilt, read 866,000
  rows a day: 17% of the limit. Only holders of the address can cause it.
- 100,000 visits a day add no rows. 1,000 orders and 200 reviews a day write about 2,200 rows more.
- Workers Free allows 10 ms of CPU per request, and Cloudflare's pages do not say plainly whether that also holds inside a
  Durable Object (its own limits page gives 30 seconds, without setting Free apart). Building the feed happens there, and takes 35 to
  50 ms on a computer with 2,000 items; the Worker only passes the finished file on. TC-29 settles it on a deployed store. If the
  10 ms do hold there, the limit has to go down to about 500 items (`FEED_LIMIT`).

### Decisions (2026-12-27)

The user confirmed 2, 3, 4, 5, and 10 one by one, as recommended, and the rest with the document.

1. **The invoice link is the proof of purchase**, one review per order and product. A store owner also has that link, so a
   dishonest one could review their own goods; no self-hosted shop can prevent that, and "Ulasan" promises nothing more.
2. **Reviews show at once**, without approval by staff; hiding needs a reason, and a low rating is not one. (As in kioslink.)
3. **No review photos** in this version.
4. **A Purchase counts at the buyer's payment confirmation**, not only once the order is Terbayar. Berdu's rule.
5. **Visitors are asked before tracking** by default; the seller can change it. (As in kioslink.)
6. **Tags may run on the checkout page, never on invoice and account pages.** (As in kioslink.) Since the build (2026-12-27) they
   run in an empty frame there: TikTok's tag turned out to send the text of clicked buttons.
7. **One id per service, no server-sent events, no Tag Manager.** Berdu takes several pixels.
8. **No Content-Security-Policy in this package.** kioslink added one; here Turnstile and other parts would need testing under it.
   The list of pages that may run tags, with its test, does the job.
9. **One feed for Google, Meta, and TikTok**, one item per combination, protected by its address.
10. **A menu Apps** between Tampilan and Pengaturan, where a Berdu user looks for these. Ulasan is under Produk: it is daily work.
11. **An order with status Refund Ditolak may be reviewed**, by the shipping rules of a Terbayar order (the user, later that day).
    Changed on 2026-12-27 from closed: the buyer still has the goods, and a store must not prevent a bad review by refusing a refund.

### Not included

Review photos, an automatic "please review" email, reviews imported or typed by staff, sorting by rating, several pixels per
service, Google Tag Manager, the Conversions API and TikTok's Events API, brand and GTIN fields, Google's product ratings
program, live tracking inside the invoice page, a list of saved checkout links, and QR codes for them.

### Acceptance (Paket A)

A Vitest test through `call()` or `Db` RPC, unless marked (browser).

| Id | Check |
|---|---|
| TC-01 | Reviews off (default): no stars, section, form, or admin tab; the page answers 404 and the API refuses. On again: earlier reviews are back. |
| TC-02 | The form opens and closes exactly as in the table under "When", also one minute before and after the 3 days. |
| TC-03 | A wrong number or secret, or a product not in that order, answers 404. Bundle and PO List items work; a hidden, deleted, or refunded product has no form. |
| TC-04 | A second save for the same order and product replaces the first; another order of the same buyer adds one. |
| TC-05 | Each review rule refuses with its message; HTML in a review or reply shows as text. |
| TC-06 | Average and number stay right after adding, changing, hiding, showing, and deleting. A hidden review stays hidden after a change, and after deleting and writing again; the deleted text is in no table. |
| TC-07 | No public page or API holds the reviewer's email, phone, order number, or secret; a hidden name shows "Pembeli". |
| TC-08 | Hiding without a listed reason is refused. No route lets staff write a review or change its stars or text. |
| TC-09 | Saving a review updates the stars on cached lists without reading the product tables again; a reviews page reads at most 21 review rows. |
| TC-10 | The product's JSON-LD has a rating only with a shown review, and equals the page's numbers. |
| TC-11 | A restored backup brings back reviews, replies, hidden ones, and the numbers on the products. |
| TC-12 | `parseCheckoutLink` reads every link the generator makes, with 0 to 3 variation groups, 50 lines, and a coupon with special characters. |
| TC-13 | (browser) A link made in admin opens Checkout with those items and the coupon, and keeps `utm_source`. |
| TC-14 | Every known courier name, with and without a service, gives its address with the number encoded; an own courier's address wins; an unknown one gives none; only `https://` is accepted. |
| TC-15 | An order in two shipments has two right links on the invoice page and in the order detail; `{{ tracking_link }}` is filled in, and empty without a resi. |
| TC-16 | The sitemap holds exactly the pages listed, and none of those left out; it is valid XML; robots.txt names it. |
| TC-17 | Without ids no page holds tracking data, a bar, or a foreign host. A malformed id is refused with its message. |
| TC-18 | With ids, a page's HTML is the same with and without cookies and still publicly cached. |
| TC-19 | Invoice, account, confirmation, recovery, and reseller signup pages never hold tracking data, and send `Referrer-Policy: strict-origin`. |
| TC-20 | An order counts once: at Bisa Dikonfirmasi, Terbayar, or Bayar di Tempat, also with two requests at the same time. Unpaid, cancelled, draft, and old orders, and wrong secrets, count nothing. The answer holds no order number, secret, or buyer data. |
| TC-21 | (browser) Before consent and after a refusal nothing goes to Meta, TikTok, or Google. After consent each event of the table is sent, `Purchase` once, and no request holds buyer data, an order number, or a secret. |
| TC-22 | The feed answers 404 when off or with a wrong address, without reading products; after "Buat alamat baru" the old address is gone. |
| TC-23 | A product with 2 groups gives one item per priced combination, with the right id, group, price, harga coret, and total for its Jumlah Minimal; reseller and cost prices, stock counts, and SKUs are nowhere in the file. |
| TC-24 | Every kind of product that is left out is absent, and the admin page counts it with its reason. |
| TC-25 | Availability is right for tracked, untracked, sold-out, backorder, and Pre Order products, and when the store hides sold-out ones. |
| TC-26 | For every feed item, the page at its `link` holds the same price in the HTML from the server. The id equals what the tracking events send. |
| TC-27 | An order does not rebuild the feed or sitemap; a product change does. |
| TC-28 | Limited staff without the permission are refused by each new route and see no menu for it; `review.moderate` includes `review.view`. |
| TC-29 | (deployed) Merchant Center reads the feed without errors in its format, and the largest feed stays within the plan's CPU limit. |

## Paket B: poin, saldo, dan afiliasi

Status: **approved by the user on 2026-12-31**, with all decisions below. Nothing is built. How to build it: PLAN.md, Phase 16, and
`phases/F16-paket-b.md`.

One store can follow Berdu's way and another a publisher's partner program, by settings only (`research/berdu-notes.md`,
`research/partner-program-notes.md`). Three stages, each releasable alone: **1** points and rewards, **2** customer balance, **3**
affiliates. Everything is off by default; off, the store looks and works as before.

Reused: the money ledger rules of `usecase/bimbel` (`balance.ts`: only grows, undoing adds the opposite row, no change below 0) and the
"one function writes the ledger" rule of `usecase/akuntansi` (its decision 0002); Shopkit's own `refreshPoResults` pattern (recompute
one order after each change), reseller signup page and form, `SectionNav`, exports, email templates, and `alarm`. `main` and the other
branches have no points, no affiliate program, and no commissions (searched 2026-12-31). No starter change is needed.

### The base: net purchases, arrival, and one door

**Net** (`net`) of an order = goods after discounts on goods, without shipping and kode unik. With Ubah Total it is never more than
total − kode unik − the shipping the buyer paid. A refund comes off the goods first: net = max(0, net − everything refunded). So "Total"
and "Total Dikurangi Ongkir" both leave 0, and a Nilai Khusus of Rp50.000 on goods of Rp200.000 leaves Rp150.000. Paying with balance
changes nothing: a balance is a way to pay, not a discount. Net is also 0 once the money the store still holds (total − everything
refunded) is no more than that shipping plus a kode unik that was added: a kode unik that was taken off would otherwise leave up to
Rp999 after a full refund.

**Turnover.** Every order that becomes Terbayar and belongs to a customer gets one row in `shopkit_turnover`: net, the day it was paid,
and the reseller group at that moment. This also happens while points are off, because the group cannot be found out later, and the
later tier package needs it. The row follows the order: it is always what the order says now.

**When a purchase counts, and for which year.** On the day it is paid (`paid_at`, store time zone). Bayar di Tempat: when staff mark it
Terbayar. An order paid on 30 December and delivered in January belongs to December's year. Unpaid, rejected, cancelled, and expired
orders never count.

**When it is ready.** What an order earns waits (**Tertunda**) until the goods have arrived and the **Masa tunggu** is over (setting, 0
to 60 days, default 7), then becomes usable at the start of the next day. "Arrived" is the day of:

| Order | Arrived |
|---|---|
| Semua Sampai (couriers, own delivery, and Ambil di Toko alike) | when staff pressed Tandai Sampai |
| Semua Terkirim, never marked | **Anggap sampai setelah** days (setting, 3 to 60, default 14) after the last shipment: many stores never press Tandai Sampai |
| Tidak Perlu (all digital) | when it was paid |
| Retur Diterima | when the return came in: staff have the Masa tunggu to refund it |
| Sudah Direfund for a part of its value, and not sent or only partly | when it was refunded: the app sends nothing after that |
| Belum Dikirim, Sudah Dipacking, Terkirim Sebagian, Retur Dikirim | not yet: it waits |

For Bayar di Tempat the later of arrival and Terbayar counts. While a refund is requested (Ingin Refund) nothing becomes ready; Refund
Ditolak goes on. A partly refunded order goes on with what is left. A store may choose "Begitu order Terbayar" for points instead
(Berdu's way): then there is no waiting, and the page says that a refund may come after the points were used. Commission always waits.
Masa tunggu and Anggap sampai setelah are one setting each for points and commission, shown on both pages under Apps; a change also
counts for orders that still wait. **What became ready stays ready**: a later refund request, return, or cancelled shipment does not
hide it again; only money refunded takes back.

**One door.** `settleOrder(sql, orderId)` reads one order, works out what turnover, points, balance, and commission should be, and
writes only the difference. It runs inside the write of every change to an order's payment, shipping, refund, or total: checkout, staff
actions, buyer actions, expiry in the alarm, and Duitku's answer. Running it twice changes nothing. `recount` does the same for many
orders, for switching on with an earlier start date and as the check on everything else. Only what was fixed at the time (the group,
whether it earns, the affiliate and percentage) is read from the stored row.

**Ledgers.** Points, balance, and commission each have their own ledger table with the same columns: customer, `delta`, `after` (the
amount after this row), kind, order or other source, reason, staff member, time. `ledger.ts` is the only code that writes them. Rows are
never changed or deleted; undoing adds a row. The current amount is `after` of the last row, one indexed read, and the sum of all
`delta` must equal it. The balance table has `CHECK (after >= 0)`: the database itself refuses to overspend. Points and commission may
go below zero, but only by taking back (below). Every check and its write are one synchronous transaction in the Durable Object, so two
tabs cannot spend the same money. Every request that spends or changes an amount carries the amount the person saw; if it changed,
nothing is written: "Jumlahnya baru saja berubah. Muat ulang halaman." That also stops a double click.

**Only the customer spends.** Using a balance, redeeming, saving a bank account, and joining need the customer's own session. In "Login
Sebagai Pelanggan" they are refused: "Masuk dengan akun pelanggan sendiri untuk melakukan ini."

### Stage 1: Poin Loyalitas

**Optional.** `shopkit.points`, off by default, switched on at Apps > **Poin Loyalitas** (`/admin/app/points`). Off stops new points and
hides everything (customers cannot make new redemption requests or cancel waiting ones while off; staff can still answer waiting requests and
return points and stock); orders paid while points were on still give their points when they become ready after switching off, taking back after a
refund goes on, and nothing is deleted (the points show again when switched back on). When switching on, staff choose **Hitung belanja sejak**:
today (default) or 1 January of this year. Orders already paid since the chosen date are counted in batches with the rules in force NOW, including orders that previously did not earn points; orders that already earned keep their points even if rules later become narrower (only open periods count; guests and Manual customers still earn nothing; the group used is the one stored when the order was paid, or today's group if no turnover row exists yet).

**Rules** (tab Aturan):

- **Siapa yang mendapat poin**: every customer who can sign in (default), or chosen: reseller groups, and "Pelanggan tanpa grup".
  Decided when the order is paid and kept; switching points off and back on with **Hitung belanja sejak** recounts orders paid since that date with the current rules (Decision 22). Guests and Manual customers earn nothing (Berdu's rule); their orders do count for turnover.
  A draft made by staff for a customer who can sign in earns, and so do Pre Order and PO List orders.
- **Belanja per poin**: rupiah for 1 point (default Rp50.000, Rp1.000 to Rp100.000.000).
- **Kapan poin bisa dipakai**: "Setelah pesanan sampai" (default) or "Begitu order Terbayar". Masa tunggu and Anggap sampai setelah.
- **Masa berlaku**: "Per tahun" (default) or "Tidak hangus" (Berdu's way).
- **Poin dipakai untuk**: Hadiah, and from stage 2 Saldo, or both.

**Points come from the accumulated net of the period, not per order**: points = net of all ready orders of the period ÷ Belanja per
poin, rounded down. Two orders of Rp30.000 at Rp50.000 per point give 1 point, and Rp10.000 stays for the next. The ledger gets the
difference each time that number changes, so an order may add 0 points. Tertunda = what the waiting orders would add.

**Periods.** Per year: orders paid from 1 January to 31 December, usable until **Berlaku sampai**, a day in the next year up to 31 March
(default 31 January). It may not be before the end of a redeem window of that year. Then the period closes:

- What is left is void, as a ledger row "Hangus". From that day it cannot be spent, also if the alarm that writes the rows is late.
- An order of that year still waiting (sent late, a long Pre Order) moves to the new year, so nothing a customer paid for is lost.
- A negative amount moves to the new year too.

In January two periods can be usable: spending takes from the one that ends first. Not expiring means one period without an end. Belanja
per poin and Masa berlaku are fixed once a period has points; a change applies from the next one ("Berlaku mulai 1 Januari 2028").
Without yearly periods a change starts a new period the next day; the page warns that customers lose their remainder.

**Refund after the points were spent.** The points are taken back anyway and the ledger may go below zero: "Poinmu −20: 20 poin
berikutnya menutup poin dari pesanan yang direfund." Nothing can be redeemed until it is above zero. Nothing is ever taken from the
customer's balance or a delivered reward. The refund dialog says beforehand: "Pelanggan ini sudah memakai poinnya: 20 poin akan menjadi
minus." A refund of an order of a closed period changes the turnover, not the points.

**Staff change points** (Ubah Poin on the customer's page): plus or minus with a reason (5 to 200 characters), at most 1,000,000 at a
time, not below zero. It counts in the running period, or in an older one that is still open.

**Hadiah** (tab): name, points, description, image, stock (empty: no limit), visible or not, order, and what the customer must fill in:
nothing, **nomor rekening** (bank, number, owner's name), or **alamat kirim** (one of their addresses). The form says: "Toko tidak
meminta foto KTP atau KK." No upload exists. A reward someone asked for can be hidden, not deleted.

**Jadwal** (tab): **Kapan saja** (default) or windows with a name, first and last day, the period they belong to, and "maksimal"
redemptions per customer; and a maximum per customer per year (default no limit). Limits count **requests**, not the quantity in one request.
Once mid-year and once at the end, or twice at the end = windows with 1 and 2, and 2 per year. Windows of one period do not overlap. Refused
and cancelled requests do not count.

**Redeeming** (`/akun/poin`): one kind of reward per request, with a quantity. The points and stock are taken at the request, so nothing
is promised twice. States: **Menunggu** → **Disetujui** → **Selesai** (delivered, with a note such as the transfer date or resi), or
**Ditolak** (from Menunggu or Disetujui, before Selesai) with a reason, or **Dibatalkan** by the customer while Menunggu. Ditolak and Dibatalkan give points and stock back. If their
period has closed meanwhile, the points go to the running one when staff refused, and are void when the customer cancelled (the page
says so before). Staff handle them at Pelanggan > **Penukaran Hadiah** (`/admin/customer/redemption`), and Home counts those that wait.

**`/akun/poin`** shows usable points per period with their last day, Tertunda, how much more to spend for the next point, rewards with
what can be redeemed now, the next window, requests, and history (20 per page). `/akun` links to it. Product pages promise no points:
with accumulation the number would be wrong.

Messages: "Poinmu belum cukup untuk hadiah ini.", "Penukaran dibuka <tanggal> sampai <tanggal>.", "Kamu sudah menukar <n> kali di jadwal
ini.", "Batas penukaran tahun <tahun> sudah tercapai." (names the window's period year, e.g. 2026 in January 2027; falls back to "tahun ini"
when none), "Stok hadiah ini habis." (or "Stok tersisa <n>." when stock > 0 is below the requested quantity), "Jumlah maksimal 1.000 per
penukaran.", "Isi bank, nomor rekening, dan nama pemiliknya.", "Isi alasan (5 sampai 200 karakter)."

**Emails** (each can be switched off): Penukaran Hadiah Baru (staff), Disetujui, Ditolak, Selesai (customer), and Poin Akan Hangus
(once, 30 days before Berlaku sampai, only to who has points left, 50 per alarm step; wording says "berlaku sampai <tanggal>" plus
`{{ redeem_note }}`, which matches the page banner: "Tukarkan paling lambat <earlier of window end and Berlaku sampai>.", "Penukaran
dibuka <first> sampai <last>.", or empty when no timely window exists or a limit is reached).

### Stage 2: Saldo Pelanggan

**Optional.** `shopkit.balance`, off by default, at Apps > **Saldo Pelanggan** (`/admin/app/balance`). One balance per customer, in
rupiah, only for customers who can sign in. It comes from points, commission (stage 3), staff, and refunds of orders paid with it.
**Customers cannot buy it or cash it out**, and the money part of a refund does not go into it (e-money rules are not checked). Each
customer's balance expires on one date (`valid_until`, the last usable day in the store's time zone; PADG 32/2025 art. 47 (2) d):
setting **Masa berlaku saldo** defaults to `12` months (`1`–`60`, cannot be turned off). Every credit moves `valid_until` to
`max(existing, today + N months)` (month ends clamped, e.g. `31 Jan + 1 = last day of Feb`); spending and staff minus never move it.
Changing the setting applies from the next credit; dates already given stay. After `valid_until`, a passed date already counts as `0`
everywhere by one shared function and the alarm books one `Hangus` (`expire`) ledger row in batches; a credit after that date first
books `Hangus`, then the credit. While `shopkit.balance` is off nothing expires; switching it back on gives every positive balance
at least 30 more days. Email **Saldo Akan Hangus** (ON by default while on) goes out once per `valid_until`, ~30 days before (never
on the day of the credit itself); a prolonged date can receive a new one. Off: it cannot be used and grows no more; amounts stay,
returns to it go on, and the page shows the total customers still hold and what expires in the next 30 days.

**Points into balance.** **Nilai 1 poin** (Rp1 to Rp1.000.000). The customer changes any whole number at `/akun/poin`, any time while
the period is open. If points are for the balance only, staff may choose **Langsung jadi saldo**: each point that becomes usable changes
by itself, after a negative amount is covered. This is Berdu's way.

**At checkout**, only signed in, after the discounts and shipping are known (coupons, minimum purchase, reseller and PO prices do not
see the balance):

- Balance lower than the total: a tick **Gunakan saldo Rp…** lowers what is left to pay. Setting "Ijinkan pembayaran sebagian di
  checkout" (default on).
- Balance equal or higher: **Saldo** is one of the payment methods and pays everything. The order is Terbayar at once, without kode
  unik, expiry, or confirmation; stock and the email follow as for any paid order.

An order keeps `total` (the full value, as today) and `balance_used`. **Sisa bayar** = total − `balance_used`, computed in one function
(`dueOf`), is what every place that asks for money uses:

| Part | With a balance |
|---|---|
| Kode unik | On Sisa bayar; none when the balance pays all |
| Bank transfer | The invoice, the confirmation form, and staff's check use Sisa bayar |
| Pembayaran Online | Duitku gets Sisa bayar and must answer with that amount. Below Rp10.000: "Sisa yang dibayar online minimal Rp10.000. Pilih metode lain, atau jangan pakai saldo." |
| Bayar di Tempat | Sisa bayar at the door |
| Diskon with condition Metode Pembayaran | Looks at the method for the rest; does not apply when the balance pays all |
| Dihitung oleh Staf (Menunggu Ongkir) | No balance in this version: the total is not known. "Saldo belum bisa dipakai kalau ongkir dihitung staf." |
| Pre Order, PO List, digital, dropship | Allowed |
| Laporan Penjualan, Home, Laba, Purchase of Pelacakan | The full total. The report adds "Dibayar dengan saldo" and the method Saldo |
| Emails, print, WhatsApp, export | Total, Saldo, Sisa bayar; variables `{{ balance_used }}` and `{{ amount_due }}` (`order_price` stays the total) |

**The balance is taken when the order is made** and is held by it.

- Cancelled, rejected, or expired: all of it goes back, once. So does a Bayar di Tempat order that was refused at the door: not Terbayar
  and Retur Diterima.
- **An order that is paid after all** (it expired, or came back; Duitku's late answer, or staff press Tandai Terbayar): the balance went
  back, so it is taken again. If it is no longer there, staff get "Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup
  lagi."; an online payment becomes Ingin Refund with that reason, as with a PO List's order. Money is never dropped.
- Ubah Metode, Ubah Total, Edit Order, and ongkir keep the held balance; the rest is computed again. A total not above it is refused:
  "Total harus lebih besar dari saldo yang dipakai (Rp…)." While the ongkir is not known, the goods after discounts must be above it.

**Refund of a mixed payment**: at most what was really paid (money + held balance − earlier refunds). It goes back to the balance first,
up to the part paid with it; the rest is money, which the store transfers itself. The dialog, the email, and the history show both
amounts. Refund Produk of a PO List order follows the same rule. Batalkan Refund takes the balance again, and is refused when it is
spent: "Saldo pelanggan sudah dipakai, jadi refund tidak bisa dibatalkan."

**Staff change a balance** (Ubah Saldo on the customer's page): plus or minus, reason (5 to 200 characters), at most Rp10.000.000 at a
time, never below zero: "Saldo tidak cukup." Drafts by staff cannot use a balance.

**Pages.** Apps > Saldo Pelanggan: the settings, the total held, customers with a balance, and what came in and out per month by kind.
"Cocokkan" adds up every ledger and names differences; it changes nothing. `/akun/saldo`: amount and history. Email: Saldo Bertambah
(customer; not for returns of an order), off by default.

### Stage 3: Afiliasi

**Optional.** Apps > **Afiliasi** (`/admin/app/affiliate`), as in Berdu: **Aktif** (off), **Query Code** (default `affiliate`; 2 to 20
of a-z, 0-9, `_`; not a name the store's pages already use), **Pemisah Kode Kupon** (`-` default, `_` or `.`). One program per store, at
Pelanggan > **Afiliasi** (`/admin/affiliate/list`, tabs Anggota, Komisi, Pencairan, Program). Off: links and affiliate coupons do
nothing, the pages answer 404; commission already earned stays and can be paid.

**Program**: Nama Afiliasi, **Masa Aktif** (days, 1 to 365, default 30), **Komisi** (%, 0.1 to 90 of the net), **Hitung pembelian
reseller** (default off), **Pembayaran Minimal** (default Rp50.000), **Tanggal Pencairan** (Tidak Ada, or 1 to 31; in a shorter month
its last day), **Dibayar lewat** (Transfer bank, Saldo, or the affiliate chooses; Saldo needs stage 2), sign-up open or not, approval by
staff (default) or at once, and the **Syarat** (Markdown).

**Joining.** `/daftar-afiliasi`, signed in: the program, the terms, a tick "Saya setuju", and where commission goes. Each changed text
of the terms is kept as a version, with who agreed to which and when. Or staff pick a customer who can sign in and press Jadikan
Afiliasi; that customer accepts the terms at `/akun/afiliasi` before the link works. Everyone gets a **Kode Afiliasi** (8 letters and
digits, never reused; staff may change it to 3 to 20, a changed one stops working). Staff can stop an affiliate, with a reason: new
orders earn nothing, earned commission goes on.

**The link** is any storefront page with `?affiliate=KODE`. `/akun/afiliasi` makes one from a pasted address of this store, or from a
product.

- Pages stay publicly cached: the server does nothing with it. The browser keeps the code and the time (localStorage `shopkit.afiliasi`,
  the last 3), and takes the parameter out of the address bar, before any tracking tag runs, so tags never see it and a copied address
  does not carry it on.
- Checkout sends them, and the server takes **the last click** within Masa Aktif whose code is active. All orders in that time count. An
  unknown code never pushes out a good one. No row is written for a click, so there are no click counts.
- **Consent.** The code says nothing about the visitor, goes to no other service, and is not part of Pelacakan's question. Still, after
  **Tolak** it is kept only for this visit (sessionStorage), and what was kept is removed. (The 3 same-origin preloaded static assets
  — stylesheet and scripts — may carry the initial address in `Referer` to the store's own server before the inline `<head>` script runs;
  accepted because they never go to external hosts.) The help text offers a sentence about it for the store's own privacy page.

**Affiliate coupon.** A discount gets the tick **Afiliasi** (Berdu's), only with a Kode Kupon. The buyer types code + separator +
affiliate code: `HEMAT-RINA2027`. A coupon with exactly the typed text wins; else the text is split at the last separator. The coupon
beats the link. Alone it is refused, and it is not offered in the list: "Kupon ini dipakai bersama kode afiliasi." Its limits count over
all affiliates. An unknown or stopped code: "Kode afiliasi tidak ditemukan."

**Whose order.** The affiliate and the percentage of that moment are written with the order. Guests and signed-in buyers count alike.

- **Own purchase** earns no commission; the order stays an ordinary purchase, with ordinary points. It is one when the buyer is signed in
  as the affiliate, or when the email or phone of the order is the affiliate's (capitals ignored, 08… and +62… alike).
  - **Signed in as the affiliate**: their own coupon is refused, "Kode afiliasimu sendiri tidak bisa dipakai.", and their link is ignored.
  - **Known only from the typed email or phone** (a guest, or someone signed in with another account): **nothing in the store tells.** The
    coupon is accepted with its discount, and preview, checkout, invoice, emails, and errors are the same as for any buyer; only the
    commission is withheld. Otherwise anyone with a code could try emails and phone numbers to find out whose it is. The price of this
    rule: an affiliate who signs out can use the discount of their own coupon, as anyone else can.
  - The commission is written as Batal, Rp0, "Pembelian sendiri". Staff see it with the order; the affiliate sees that row like any other.
  - Someone using another phone and email cannot be detected: staff see name and address with each commission, and can refuse it while it
    waits, with a reason. The affiliate reads that reason, and the form says so: it must not name the buyer.
- **Reseller buyers** pay a reseller price, so they earn the affiliate nothing unless "Hitung pembelian reseller" is on.
- Never: staff drafts, PO List orders.

**Commission** = net × percentage, rounded down. States: **Tertunda** (from Terbayar until arrival and Masa tunggu), **Siap Dicairkan**,
**Dicairkan**, **Batal**. Before Terbayar it shows as "Menunggu pembayaran". A refund lowers it in proportion; one already paid out is
taken from the next payout, and the ledger may be below zero until then.

**Staff change a commission by hand** (Ubah Komisi on the affiliate, as Berdu's "Penghasilan Baru"; `affiliate.manage`): plus or minus, a
reason (5 to 200 characters) that the affiliate reads, at most Rp10.000.000 at a time, for any member, also a stopped one. It is a row in
the commission ledger without an order, Siap Dicairkan at once, dated the day it is made: a plus goes into the payout of the month
after, a minus lowers the next payout. By hand it cannot go below zero: "Komisi yang belum dicairkan tidak cukup." A row is never
changed; a mistake is put right with the opposite one. Lists and the export show it as "Penyesuaian".

**Payout** (tab Pencairan), as in Berdu, is for the months before: what became ready up to the last day of last month, minus what was
taken back since, once it reaches Pembayaran Minimal; less waits for the next month. On the Tanggal Pencairan Home shows how many affiliates wait to be paid.
Staff transfer the money themselves, then press **Tandai Dibayar** (date, note), or **Masukkan ke Saldo**; for one affiliate or several.
The payout keeps amount, months, and bank account of that time. For **Tandai Dibayar** (bank transfer), staff get an optional field
**Potongan pajak (Rp)** (per affiliate when paying several at once): whole rupiah, empty or `0` by default, at least `0` and less than
the payout; **Masukkan ke Saldo** has no such field (the same amount leaves one ledger and enters the other). The app computes no tax
and suggests no amount; the help text says so. The commission ledger goes down by the full payout, **Pembayaran Minimal** checks the
gross commission before the deduction, the payout stores **Komisi**, **Potongan pajak**, and **Ditransfer** (= Komisi minus Potongan
pajak), and staff and the affiliate see all three when there is a deduction (otherwise only the amount). Export and **Komisi Dicairkan**
email include it in 16n. **Batalkan Pencairan** with a reason adds the opposite rows (giving back the full commission), for one into
the balance only while it is still there, and sends no email. The app pays nothing by itself. Tax on commission and rewards is the store's own matter; the
app computes none.

**What an affiliate sees** (`/akun/afiliasi`): code, link maker, coupons to use, terms, bank account or Saldo, totals per state,
payouts, and per commission the date, net value, commission, and state, with the reason when it is Batal. **Never anything of the
buyer**: no name, contact, place, order number, or products.

**Emails**: Pendaftaran Afiliasi Baru (staff), Afiliasi Disetujui, Ditolak, and Komisi Dicairkan (affiliate).

### Access, menus, exports, deletion, backup

| Permission | Allows |
|---|---|
| `point.view` Lihat poin dan penukaran | Points on a customer's page, Penukaran Hadiah without bank accounts |
| `point.redeem` Proses penukaran hadiah | Setujui, Tolak, Selesai; sees bank account and address |
| `point.edit` Ubah poin pelanggan | Ubah Poin |
| `point.manage` Atur poin dan hadiah | Apps > Poin Loyalitas |
| `balance.view` Lihat saldo pelanggan | Balance and history, the totals |
| `balance.edit` Ubah saldo pelanggan | Ubah Saldo (Berdu's Kewenangan) |
| `balance.manage` Atur saldo | Apps > Saldo Pelanggan |
| `affiliate.view` Lihat afiliasi | Members and commissions, without bank accounts |
| `affiliate.manage` Atur afiliasi | App and program settings, approve, stop, refuse a commission, Ubah Komisi |
| `affiliate.payout` Cairkan komisi | Pencairan, with bank accounts |

Nobody limited gets them by itself, each includes its `.view`, and a route without a rule stays refused. Refunding still needs only
`order.refund`: the parts follow from the order. Payment and balance settings are apart: `settings.payment` does not switch the balance
on.

- **Menus**: Pelanggan becomes Pelanggan, Penukaran Hadiah, Afiliasi (tabs); Apps gets Poin Loyalitas, Saldo Pelanggan, Afiliasi. What
  is off is shown only under Apps.
- **Customer's page**: cards Poin, Saldo, and Afiliasi with the kode, history, and actions.
- **Export** (`data.export` and the records' own view; **Pencairan Afiliasi** requires `affiliate.payout`): Poin, Penukaran Hadiah, Saldo, Transaksi Afiliasi, Pencairan; bank accounts only with the permission that shows them. The order export gets Saldo Dipakai, Sisa Bayar, and Afiliasi only while the feature is on.
- **Deleting a customer** is refused while they have a balance, an order that holds one, commission waiting or unpaid, or a reward asked
  for: "Pelanggan ini masih punya saldo Rp…. Selesaikan dulu." Points alone do not stop it: the dialog says how many are lost. Ledger
  rows stay without the customer, for the totals; bank accounts, addresses, and the agreement are erased.
- **Backup** holds every new table; none is `rowlessTables`. The affiliate's bank account is in the backup file, as customers' addresses
  are.
- **Limits** with `reserveAttemptKeys`: redeeming, changing points, and joining, 10 per customer in 15 minutes.

### Data (Paket B)

From migration `shopkit_0043` on, each stage only its own tables.

- Stage 1: `shopkit_turnover` (order, customer, group, paid day, net, earns, period, state, `ready_at`), `shopkit_point_periods` (first
  and last day, closing day, rupiah per point, closed at), `shopkit_point_entries`, `shopkit_rewards`, `shopkit_reward_windows`,
  `shopkit_redemptions` (reward and points as they were, quantity, state, bank or address, note).
- Stage 2: `shopkit_balance_entries`; `orders.balance_used` (default 0); the value `balance` for `orders.payment_method`, whose `CHECK`
  needs the column made anew, as for Duitku.
- Stage 3: `shopkit_affiliates` (customer, code, state, bank account, where to), `shopkit_affiliate_terms`, `shopkit_commissions`
  (order, affiliate, percentage, net, amount, through link or coupon, state, `ready_at`), `shopkit_commission_entries`,
  `shopkit_payouts`; `discounts.affiliate`.

### Cost (Free Plan)

Stage 1 numbers were **measured** on 2026-12-31 (`stage1-proof.test.ts`, 500 customers, 5,000 paid orders, 20 rewards, 500 redemptions);
Stage 2 and Stage 3 rows remain estimated until built. An index counts as one more row written (Cloudflare D1 pricing, which Durable Objects
follow).

| What | Estimated | Measured (Stage 1) | Notes |
|---|---|---|---|
| Public pages, also through an affiliate link | 0 more | **6 read / 0 written** (cold product off vs on); Home **6/0** both (was 5,006/0 before `0048`) | Identical; nothing added to cached pages |
| One order from payment to ready points | ~14 written, ~10 read/change | **Points delta: +57 read / +11 written** (`when: 'arrived'`, incl. ready alarm); base store full lifecycle (checkout→proof→confirm→ship→delivered): **106 read / 58 written (off)**, **163 read / 69 written (on)** | `0048` adds +3 written/order; `settleOrder` alone at `when: 'paid'` is 45 read / 6 written |
| The same with balance and commission | ~31 written | *(Stage 2/3)* | Not built yet |
| 1,000 orders a day (whole lifecycle) | 14,000 written (14%, points est.) | **Off: 58,000 written (58%), 106,000 read (2.1%)**; **On: 69,000 written (69%), 163,000 read (3.3%)** | Plus ~2,000 written (2%) / ~33,080 read (0.7%) for 5×200 daily ready alarms |
| Checkout, signed in | 2–4 more read | *(Stage 2/3)* | Stage 1 adds 0 checkout reads |
| `/akun` (`pointsSummary`) | — | **0/0 off, 9/0 on** | Private, `no-store` |
| `/akun/poin` (`storeRewards`) | < 200 read | **83 read / 0 written** (176 at 200 entries/100 orders/50 reqs) | Private, `no-store`, indexed |
| Becoming ready (alarm) | 1/day, ≤ 200/step | **0 waiting: 14 read / 0 written; 200 waiting: 6,616 read / 400 written** | Partial index `shopkit_turnover_pending` |
| Closing a year (500 customers) | ~3 written/customer (1,500) | **46,652 read / 2,001 written** (3 steps, ~4.0/customer) | +33% vs est.: expire/carry rows + index updates, once a year |
| Switching on "sejak 1 Januari" (5,000 orders) | ~3 written/order (15,000) | **164,108 read / 30,029 written** (26 batches, ~6.0/order) | +100% vs est.: turnover row + entry + index writes; daily cap 8,000 ≈ 48,000 written (48%) |
| `Poin Akan Hangus` (500 customers, 10 steps) | — | **26,518 read / 3,010 written**; `pointsDue` before/after: **9 read** | Once/day in last 30 days, `O(periods)` idle check |

**1,000 orders/day Free Plan budget (100,000 written, 5,000,000 read):** Base store transfer lifecycle (checkout, proof, staff confirm, 1 shipment, delivered — excluding SMTP outbox & cache rebuilds; includes `shopkit_0048_orders_unshipped`) uses **58,000 written (58%) / 106,000 read (2.1%)**. Enabling Stage 1 points (`when: 'arrived'`) adds **11,000 written (11%) / 57,000 read (1.1%)** plus ~2,000 written (2%) for daily ready alarms (~**71,000 written (71%)** total), leaving ~29,000 writes/day for redemptions, mails, sessions, and batched jobs. *(Earlier ~14% note was the pre-build estimate for points alone, not the base store.)*

#### Stage 3: Affiliates (measured with `order-affiliates.test.ts`, `commissions.test.ts`, `payouts.test.ts`, `affiliate-portal.test.ts`, `affiliates.test.ts`)

Scenario: **1,000 orders/day (300 by affiliates, 700 regular) + 10,000 public visits/day** vs Free Plan limits (**5,000,000 read / 100,000 written** per day).

| What | Read | Written | % of Free Plan / day |
|---|---|---|---|
| Base order lifecycle (off, warm steady-state; cold first boot `113/67`) | 112 / order | 67 / order | — |
| Affiliate link lifecycle (checkout→proof→confirm→ship→delivered + ready alarm) | 158 + 20 = **178 / order** | 88 + 14 = **102 / order** | delta vs off: +66 read / +35 written |
| **1,000 orders/day** (700 regular + 300 affiliate) | **131,800** | **77,500** | **2.6% read / 77.5% written** |
| **10,000 public visits/day** (cold cache `6/0`; warm cache `0/0`; no row written per click) | ≤ **60,000** | **0** | ≤ **1.2% read / 0% written** |
| `/akun/afiliasi` (500 commissions, 100 payouts, `LIMIT 21` paging) | view **11**, komisi **25**, pencairan **24**, penyesuaian **3** | 0 | O(page) |
| `/daftar-afiliasi` & `/akun` (1,000 members) | guest signup **16**, `/akun` summary **3**, view **17**, code check **3** | 0 | O(1) / indexed |
| Admin `tab Komisi` (5,000 commissions; filtered by 1 affiliate `O3`: 405/45 of 450) | **85** (filtered: **473 / 92**) | 0 | Indexed |
| Admin `tab Pencairan` (500 affiliates, 5,000 commissions) | **2,261** | 0 | Batched cutoff |
| Home reminder (cached `WeakMap` + store day) | ≤ **2** | 0 | Warm cache |

*Note: With both Stage 1 points (`+11` written/order + `~2,000`/day alarms) and Stage 3 affiliates (`+35` written/order for 300 affiliate orders) enabled simultaneously at 1,000 orders/day, writes reach ~**90,500/day (90.5% of 100,000)** before mails, sessions, and batched jobs. High-volume stores running both should watch daily Durable Object write usage or consider Workers Paid.*

New writes that change no price, stock, or page go into `NON_STOREFRONT_WRITES`.

#### Admin order list (`listOrders`, 0.3.1 Part 1 redo, measured by `order-list.test.ts`)

`listOrders` reads exact tab and payment/shipping facet totals from `shopkit_order_counts (payment_status, shipping_status, n)` (`WITHOUT ROWID`, maintained by SQL triggers on `shopkit_orders` in `shopkit_0049_order_counts` — so totals survive Durable Object sleep and order writes with zero memory cache), picks either a covering/partial index seek (`shopkit_orders_rare_ship` for `packed`, `shopkit_orders_unshipped` for rare `unshipped`, `shopkit_orders_payment` for rare payment statuses) or a `NOT INDEXED` primary-key walk (`ORDER BY o.id DESC LIMIT ? OFFSET ?`, using `<>`/`=` for `active` so Cloudflare SQLite charges 1 `rowRead` per scanned row instead of 2) depending on the known count vs. expected walk length, and enriches only the ~20 rows returned without re-reading `shopkit_orders`. Filtered queries (`from`/`to`, `label`, `preorder`, `method`) keep the DO `WeakMap` count cache. `backup/dump.ts` emits all `CREATE TABLE` + `INSERT` statements before `CREATE TRIGGER`, so backup/restore never double-counts. Search (`?q=`) still uses `haystack` with resi: 5,041 read at 5k, 50,041 read at 50k. `OrderList.tsx` fetches `GET /api/admin/shopkit/order-labels` once per minute (`staleTime: 60_000`) and reads `shopkit.preorder` from cached public settings (no per-tab count query).

Realistic mix: ~88% paid/delivered, 3% unpaid/unshipped, 2% paid/unshipped, 1% paid/packed, 2% paid/shipped, 1% refunded/delivered, 3% failed/unshipped (`5k` includes items, shipments on shipped/delivered, and labels on 1/5 orders). Cold equals warm on unfiltered tabs because totals live in `shopkit_order_counts`.

| Tab | 5k p1/p5 (old 0.3.0) | 5k p1/p5 COLD (new) | 50k spread p1/p5 COLD (new) | 50k all-failed-old p1/p5 COLD |
|---|---|---|---|---|
| `(all)` | 5,040 / 5,120 | **116 / 198** | **48 / 128** | **48 / 128** |
| `active` | 10,104 / 10,406 | **466 / 1,702** | **364 / 1,197** | **247 / 1,151** |
| `unshipped` | 283 / 566 | **233 / 175** | **765 / 1,131** | **1,054 / 1,054** |
| `packed` | 5,137 / 5,568 | **156 / 43** | **88 / 168** | **88 / 168** |
| `shipped` | 5,093 / 5,296 | **121 / 206** | **49 / 141** | **49 / 141** |
| `unpaid` | 3,743 / 3,877 | **276 / 274** | **776 / 1,585** | — |
| `paid` | 1,494 / 1,494 | **120 / 203** | **50 / 140** | — |
| `refunded` | 1,598 / 1,598 | **182 / 53** | **542 / 542** | — |
| `succeeded` | 1,956 / 2,034 | **121 / 206** | **50 / 143** | — |
| `failed` | 5,026 / 5,162 | **302 / 292** | **581 / 1,574** | **123 / 62** |
| `done` | 5,154 / 5,661 | **121 / 206** | **49 / 142** | **51 / 143** |

*Note: Measured with `stage1-proof.test.ts`: full transfer lifecycle with `shopkit_0049_order_counts` is **110 read / 67 written (points off)** and **167 read / 78 written (points on)** (+9 trigger writes/order: +1 insert, +2×4 status changes; `shopkit_orders_rare_ship` adds 0 writes on normal delivered orders). `5k active p5` is 1,702 because only ~7% of orders are active (350/5,000) and we do not index transient `'shipped'` (which would push lifecycle writes from 78 to 80); `HOME_AUDIT` at 5k: `ordAll` **45 read**, `ordActive` **30 read**, `ordUnshipped` **28 read**, `homeFigures` **55 read**. At 50k spread, `unpaid`/`failed` are ~3% (~1,500 rows), so scanning `shopkit_orders_payment` (~1,585 / ~1,574) beats walking ~3,333 PK rows. In `50k all-failed-old`, 50 expired orders sit at `id <= 50` and `tab=failed` reads **123 / 62**.*

### Decisions (2026-12-31)

From the user, with the outline: three stages in this order; points apart from the balance; accumulated net; pending until some days
after arrival; taken back in proportion; bank account only, no identity card photo; the store transfers commission itself, or it goes to
the balance; no top-up or cash-out; one balance and one program; balance pays part or all; everything off by default; tiers later,
turnover from stage 1.

Worked out in this spec, and approved by the user the same day:

1. **The year of a purchase is the year it was paid**, in the store's time zone, however late it arrives.
2. **"Arrived" without Tandai Sampai** is 14 days after the last shipment, then 7 days of waiting. Both can be changed.
3. **Only customers who can sign in earn points**, also for orders staff make for them, and for orders made with their email without
   signing in: those are in their order list today too. Spending always needs the sign-in.
4. **A refund comes off the goods first**, then shipping: the simplest rule that gives 0 for a full refund.
5. **`total` stays the full value** and Sisa bayar is separate. The other way (a balance lowers the total) would have made sales
   reports, minimum purchases, and tracking too low.
6. **The balance part of a refund goes back to the balance, first.** Otherwise a refund would be a way to cash out.
7. **Last click, 30 days, percentage fixed at the order.** A coupon beats a link.
8. **Affiliates see no order number and no products**: someone who sent the link to one friend would know what that friend bought.
9. **A table per ledger, one function for all**: points are not rupiah, and one shared table would make adding up the wrong thing easy.

Asked as open questions, and answered by the user with the recommendation:

10. **A purchase through one's own affiliate link earns no commission, but ordinary points.** Changed from the outline ("earns nothing"):
    an affiliate who tests their own link would otherwise lose a year's points without noticing.
11. **An order still under way when the points' year closes moves to the new year.** Voiding it would punish the customer for a late
    courier or a long Pre Order.
12. **Points already spent when an order is refunded go below zero**, covered by the next purchases, never taken from the balance.
13. **Reseller buyers earn an affiliate nothing by default**, with a switch: their price already holds a discount.
14. **One commission percentage per store**, not per product and category as in Berdu. Such rows can come later without changing old
    commissions, because each keeps its own percentage.
15. **After Tolak at Pelacakan the affiliate code is kept only for that visit.** Keeping it longer goes against what the visitor will
    think they refused.

Added the same day:

16. **Staff can add or lower a commission by hand**, with a reason (the user).
17. **A withheld commission is never told to someone who only typed an email or phone** (worker; the user left the choice open).
18. **Three gaps closed while preparing the build** (worker, reported to the user): net 0 also with a kode unik that was taken off, a partly refunded order
    that is never sent, and what is ready stays ready. Each is in the text above.
19. **Orders paid while points were on still earn after switching off** (the user, 2026-12-31): only orders paid while points are off earn
    nothing. Points remain hidden while off and show again when switched back on.
20. **Staff may refuse an approved redemption before it is Selesai** (the user, 2026-12-31): `Ditolak` is allowed from both `Menunggu` and
    `Disetujui` with a reason, returning points and stock once. Customer `Dibatalkan` remains `Menunggu` only.
21. **Window and yearly redemption limits count requests, not quantity** (the user, 2026-12-31): a request with `qty > 1` counts as one
    redemption toward window and yearly caps; points and stock already limit quantity.
22. **Recounting after switching points back on uses today's rules (add-only)** (the user, 2026-12-31): orders paid since the chosen **Hitung belanja
    sejak** date are counted with the rules in force now, including orders that did not earn when paid (e.g., their group was excluded then).
    Orders that already earned keep their points even if the rules later become narrower. Closed periods stay out, guests and Manual customers
    still earn nothing, and the group checked is the one stored when the order was paid (or today's group when no turnover row exists yet). Both
    **Hitung belanja sejak** places in admin state this clearly.
23. **Customer balance expires with a rolling validity date** (the user, 2026-12-31): to align with Bank Indonesia's PADG 32/2025
    art. 47 (2) d, each customer's balance has one `valid_until` (last usable day in the store's time zone). **Masa berlaku saldo**
    defaults to `12` months (`1`–`60`, cannot be disabled); every credit extends `valid_until` to `max(existing, today + N months)`
    with month-end clamping; spending/minus never moves it; expiry pauses while Saldo Pelanggan is off, and switching back on gives
    every positive balance at least 30 more days. Email **Saldo Akan Hangus** is ON by default, ~30 days before, once per date (never
    on the credit day). *(16g note: a balance held by an order does not expire while held; returning it gets a new date; re-taking
    it for a late payment follows `"tidak cukup lagi"` if expired since.)*
24. **Optional tax deduction field on affiliate bank payouts** (the user, 2027-01-01): **Tandai Dibayar** (bank transfer) accepts an
    optional **Potongan pajak (Rp)** per affiliate (whole rupiah, default empty/`0`, `0 <= tax < payout`). The app computes no tax and
    suggests no amount (help text states this). **Pembayaran Minimal**, the commission ledger, and **Batalkan Pencairan** all use the
    full gross commission; the payout stores **Komisi**, **Potongan pajak**, and **Ditransfer** (`Komisi - Potongan pajak`). **Masukkan
    ke Saldo** has no tax field. Shown as all three amounts when there is a deduction (otherwise only the amount); added to exports and
    **Komisi Dicairkan** email in 16n.

### Open questions

None.

### Not included (Paket B)

Partner tiers that rise and fall with turnover (the next package), top-up and cash-out, refunds of money into the balance, balance with
"Dihitung oleh Staf" or in staff drafts, choosing how much of the balance to use, several balances or programs,
commission for sign-ups or per product, category, or catalog, commission on several levels, click counts, setting an affiliate on an
order by hand, transfers through a bank or gateway, tax, points for reviews or sign-ups, points per product or with conditions, points
promised on product pages, identity cards, gifts of points between customers, WhatsApp messages, and importing points or balances (staff
can add a starting amount with a reason).

Not checked: the rules on e-money and on tax for prizes and commission; whether the store's own terms are legally enough.

### Acceptance (Paket B)

A Vitest test through `call()` or `Db` RPC, unless marked (browser). Numbers go on after Paket A.

| Id | Check |
|---|---|
| TC-30 | All off (default): no page, menu entry, checkout field, export column, or API of Paket B is there, and the tests from before pass unchanged. | ✅ Stage 1, 2 & 16k: `points-admin.test.ts`, `store-points.test.ts`, `balance.test.ts`, `affiliates.test.ts`, live `0.2.0`/`0.3.1` upgrades |
| TC-31 | Random sequences of all payment, shipping, refund, expiry, and online actions: after each, every stored row equals what `recount` finds from the orders and the values fixed at the time, and each ledger's sum equals its last `after`. | ✅ Stage 1: `turnover.test.ts`, `points.test.ts` (6 seeds), `rewards.test.ts` (6 seeds; 64/64 sweep) |
| TC-32 | Net: product and shipping discounts, kode unik both ways (0 after a full refund and after Total Dikurangi Ongkir), Ubah Total up and down, gifts, bundles, reseller prices, a PO List product refunded alone. | ✅ `turnover.test.ts` TC-32 |
| TC-33 | Each row of the "Arrived" table, one minute before and after the moment; Bayar di Tempat paid after delivery; a refund request holds it, Refund Ditolak lets go; a cancelled shipment starts again. | ✅ `turnover.test.ts` TC-33 |
| TC-34 | Two ready orders of Rp30.000 at Rp50.000 per point give 1 point; a third of Rp40.000 gives the second. | ✅ `points.test.ts` TC-34 |
| TC-35 | An order paid on 31 December 23:59 store time and one a minute later are in different years; the first, delivered in January, is of the old one. | ✅ `points.test.ts` TC-35 (Jakarta & Jayapura) |
| TC-36 | Closing: left-over points void once; waiting orders and a negative amount move; after the closing day nothing is spent, also before the alarm ran. | ✅ `points.test.ts` TC-36 (incl. late alarm, idempotent & interrupted close) |
| TC-37 | A guest, a Manual customer, and a group not chosen earn nothing; turnover is there for each; moving to a chosen group does not change older orders. | ✅ `points.test.ts` TC-37 |
| TC-38 | A refund takes back exactly the difference, in part and whole, also below zero; Batalkan Refund gives it again. | ✅ `points.test.ts` TC-38 |
| TC-39 | Two redemptions at once with points for one: one succeeds. Stock and "maksimal" per window and per year hold in the same way. | ✅ `rewards.test.ts` TC-39 |
| TC-40 | Windows of 1 and 2 with 2 per year allow once mid-year and once at the end, or twice at the end, and no more. | ✅ `rewards.test.ts` TC-40 |
| TC-41 | Ditolak and Dibatalkan give points and stock back once; a refusal after closing gives them to the running period. | ✅ `rewards.test.ts` TC-41 |
| TC-42 | A changed Belanja per poin leaves the running period as it is. "Sejak 1 Januari" gives what the orders would have given, and a second run changes nothing. | ✅ `points.test.ts` TC-42 (+ `points-admin.test.ts` pacing) |
| TC-43 | Two checkouts at once with one balance: one succeeds; the other writes no order, takes no stock, and uses no coupon. The database refuses a row below zero. | ✅ `balance.test.ts` (ledger), `order-balance.test.ts` |
| TC-44 | Part paid with balance, for transfer with kode unik both ways, Duitku, and Bayar di Tempat: Sisa bayar is the same on checkout, invoice, confirmation, staff pages, print, emails, and in the request to Duitku. | ✅ `order-balance.test.ts`, `order-balance-screens.test.ts` |
| TC-45 | Balance equal to or above the total: Terbayar at once, stock once, no kode unik or expiry, digital products delivered, one Purchase with the full total. | ✅ `order-balance.test.ts` (incl. G2, G3) |
| TC-46 | Cancelled, rejected, and expired (by staff and by the alarm) orders, and an unpaid Bayar di Tempat order that came back, give the balance back exactly once. | ✅ `order-balance.test.ts` |
| TC-47 | An expired mixed order paid late takes the balance again; when it is spent, staff are refused and an online payment becomes Ingin Refund for the money received. | ✅ `order-balance.test.ts` (incl. G1), `mixed-orders.test.ts` (J1, J3) |
| TC-48 | Ubah Metode, Ubah Total, Edit Order, and ongkir keep the held balance right and refuse a total not above it. | ✅ `mixed-orders.test.ts` (incl. J3, J4) |
| TC-49 | Refunds of a mixed order, in one or more parts: balance first, never more than was paid by either; Batalkan Refund only while the balance is there. | ✅ `mixed-orders.test.ts` (incl. J1, J2, 3,000-step random simulation) |
| TC-50 | Sales reports and Home give the same numbers whether an order was paid with money or balance; the new figure equals the sum of `balance_used`. | ✅ `order-balance-screens.test.ts` |
| TC-51 | "Langsung jadi saldo": a paid order gives balance at once (Berdu's way), and new points cover a negative amount first. | ✅ `points-convert.test.ts` (incl. K1–K5, 3,000-step exact-books fuzz) |
| TC-52 | A staff session as the customer, a guest who types the customer's email, and another customer cannot use, see, or change a balance, points, or an affiliate account. | ✅ Stage 1, 2 & 16k: `store-points.test.ts`, `rewards.test.ts`, `balance.test.ts`, `points-convert.test.ts`, `stage2-proof.test.ts`, `affiliates.test.ts` |
| TC-53 | A page's HTML and cache headers are the same with and without the affiliate parameter, and no request is made for a click. | ✅ `order-affiliates.test.ts` (TC-53) |
| TC-54 | The last active code within Masa Aktif counts, one second before and after its end; an unknown or stopped one does not push it out. A coupon beats the link. | ✅ `order-affiliates.test.ts` (TC-54) |
| TC-55 | `HEMAT-ABC` works as an ordinary coupon of that name, and otherwise as HEMAT with affiliate ABC; alone, unknown, and stopped are refused with their messages. | ✅ `order-affiliates.test.ts` (TC-55) |
| TC-56 | Own purchase by account, by email in capitals, and by phone as 08… or +62…, earns no commission and does earn points; through one's own link or coupon alike. A reseller's purchase follows the switch. | ✅ `order-affiliates.test.ts` (TC-56) |
| TC-57 | (browser) After Tolak the code is gone when the browser closes; with ids set, no request to Meta, TikTok, or Google holds it. | ✅ `order-affiliates.test.ts` (head script) + Chromium HAR check (16l N1, port `5198`, 1280 & 360 px) |
| TC-58 | No answer to an affiliate holds a buyer's name, contact, place, order number, secret, or product. | ✅ `affiliate-portal.test.ts` (JSON & HTML privacy, isolation) |
| TC-59 | A payout holds only what was ready by the end of last month, respects the minimum, and happens once with two staff at once; a later refund lowers the next; Batalkan Pencairan restores both ledgers. | ✅ `commissions.test.ts`, `payouts.test.ts` (incl. Case C/D, tax bounds, extended TC-31) |
| TC-60 | Commission into the balance adds the same amount to one ledger as it takes from the other, in one write. | ✅ `payouts.test.ts` (Saldo payout & cancel) |
| TC-61 | Terms: the link works only after agreeing; the version agreed to stays readable after a change. | ✅ `affiliates.test.ts` (16k, incl. M1 terms version 409) |
| TC-62 | Limited staff are refused by each new route without its permission, see no menu for it, and never get a bank account without `point.redeem` or `affiliate.payout`. | ✅ Stage 1, 2 & 3: `points-admin.test.ts`, `balance.test.ts`, `stage2-proof.test.ts`, `affiliates.test.ts`, `commissions.test.ts`, `payouts.test.ts`, `stage3-proof.test.ts` (17 admin routes + 3 storefront routes; `export/affiliate_payouts` requires `data.export` + `affiliate.payout`) |
| TC-63 | Deleting a customer is refused in each case listed, works after settling, and leaves no name, bank account, or address in the new tables. | ✅ Stage 1, 2 & 3: `points-admin.test.ts`, `rewards.test.ts`, `balance.test.ts`, `mixed-orders.test.ts`, `affiliates.test.ts`, `commissions.test.ts`, `payouts.test.ts`, `stage3-proof.test.ts` |
| TC-64 | A restored backup holds every new table, and "Cocokkan" finds no difference. The upgrade from 0.2.0 with orders in every status changes no order's total, status, or report. | ✅ Stage 1, 2 & 3: `stage1-proof.test.ts`, `stage2-proof.test.ts`, `stage3-proof.test.ts` (0.4.0 → `0055`–`0058`, all 11 Stage 3 tables in backups), `upgrade.test.ts`, live `0.2.0`→`HEAD` and `0.3.1`→`HEAD` upgrades |
| TC-65 | Row counts of the "Cost" table hold, within a quarter, for 500 customers and 5,000 orders. | ✅ Stage 1, 2 & 3: `stage1-proof.test.ts`, `stage2-proof.test.ts`, `order-affiliates.test.ts`, `commissions.test.ts`, `payouts.test.ts`, `affiliate-portal.test.ts` |
| TC-66 | (browser) The whole flow of each stage on phone and desktop: both ways of the settings (Berdu's, and a partner program). | ✅ Stage 1 (`shots-16e-2/`), Stage 2 (`shots-16j/`), Stage 3 (`shots-16k/`, `shots-16m2/`, `shots-16n1/` at 1280 & 360 px; export buttons & live SMTP not browser-tested) |
| TC-67 | Ubah Komisi adds and lowers with a reason, never below zero, also with two staff at once; a plus is in the next month's payout, a minus lowers the next one; without `affiliate.manage` it is refused. | ✅ `commissions.test.ts` (TC-60/Ubah Komisi), `payouts.test.ts` (payout cutoff & extended TC-31) |
| TC-68 | With an affiliate's coupon, the answers of preview, checkout, and invoice for a guest who types the affiliate's email or phone equal those for a stranger's (order number and secret apart); only the affiliate's own session is refused. | ✅ `order-affiliates.test.ts` (TC-68) |
| TC-69 | Saving point settings decides by the running period's `last_day`, never the previous setting: toggling `yearly` off/on or changing `per` on a yearly period with entries never cuts it mid-year; a real open-ended period still ends today. | ✅ `bugbash-030.test.ts` (#1, #1b) |
| TC-70 | Pressing Keluar clears `shopkit.buyer` (not the cart); an expired/deleted session also clears it on checkout; `RecoverCart` drops `shopkit.signedIn` when restoring a cart link; a signed-in customer never inherits another person's remembered fields, while guests keep checkout convenience. | ✅ `site/buyer-storage.ts`, `AccountForms.tsx`, `CheckoutPage.tsx` (browser check: Keluar on `/akun` clears `shopkit.buyer` and keeps `shopkit.cart`; guest empty/kept; new account clean address) |
| TC-71 | Point shortage uses one helper (`missingPointsFor`) with signed balance (`−1` for cost `2` → `3`) and `qty × price` (`2 × 2` at `0` → `4`) across reward cards, dialog validation, and race-refusal updates. | ✅ `bugbash-030.test.ts` (#3) |
| TC-72 | `NumberInput` defaults to lenient parsing on every keystroke (exact `6920a40e81` behavior: `"85.0000"`, `"85.00"`, `"1150.000"`, `"Rp 85.000,-"`). Opt-in `strict` (used by Ubah Poin only) shows plain digits on focus (`"1500"`), formats on blur (`"1.500"`), accepts `"1.500"` / `"Rp1.500"`, and rejects `"1.5"`, `"1,5"`, and disallowed `"-1"` on blur and submit (keeping bad text visible). | ✅ `bugbash-030.test.ts` (#4) + browser check (product price `85.000`→`85.0000` saved `850.000`; Ubah Poin `1.500`→focus `1500`→`15.000`, `"1.5"`/`"-1"`/Enter) |
| TC-73 | Shopkit dialogs with textareas use `field-sizing-fixed` (and `min-w-0` on `DialogContent`/forms) so a 200-character unbroken word wraps inside the dialog at 360 and 1280 px without editing starter `src/ui/`. | ✅ browser check (`shots-bb/1280-adj-overflow-after.png`, `360-adj-overflow-after.png`) |
| TC-74 | Redemption `bankNumber` accepts only digits with spaces, dots, or dashes (5–30 digits after cleaning), rejects other characters, stores digits only, and leaves older rows readable. | ✅ `bugbash-030.test.ts` (#6) |
| TC-75 | Checkout and Draft forms match `shopkit.uniqueCode` (`add` / `subtract` / `off`) in copy; admin order detail and print views format negative unique codes with `signedRupiah` (`−Rp254`, matching invoices). | ✅ `bugbash-030.test.ts` (#7), `CheckoutPage.tsx`, `DraftForm.tsx`, `OrderDetail.tsx`, `print.tsx` |
| TC-76 | Refund dialog points warning shows `"Memeriksa poin pelanggan…"` while loading (when points are on or open) and `"Poin pelanggan tidak bisa diperiksa. Refund tetap bisa dilanjutkan."` on error, never blocking the refund. | ✅ `RefundPointsWarning.tsx` |
| TC-77 | Deleting a reseller group selected in `shopkit.pointsFor` warns in the dialog (and notes when it is the only group so nobody earns points afterwards); deleting the only group stores `[]`, never `'all'`. | ✅ `bugbash-030.test.ts` (#9), `customers.ts`, `ResellerGroups.tsx` |
| TC-78 | When points are switched off and back on with **Hitung belanja sejak**, an order that was ineligible when paid earns under the new rules once recounted (staying 0 without off/on), and an order that already earned keeps its points when rules become narrower (Decision 22). | ✅ `bugbash-030.test.ts` (Decision 22) |
| TC-79 | Balance base (`16f`): `ledger.ts` is the sole writer (`CHECK after >= 0`), `Ubah Saldo` enforces `seen`, limits (Rp1–Rp10.000.000), reason (5–200 chars), rate limit (10/15m), `"Saldo tidak cukup."`, `Cocokkan` detects tampering, `/akun/saldo` is `private, no-store` read-only for `"Login Sebagai Pelanggan"`, and deleting a customer with active balance is refused. | ✅ `balance.test.ts` |
| TC-80 | Balance expiry (`16f`, PADG 32/2025 art. 47 (2) d): `addMonthsClamped` handles month/leap/year ends and store time zones; credits extend `valid_until` and never shorten; minus/spend never moves it; changing `Masa berlaku saldo` applies from the next credit; late alarm already shows `0` via one shared function and books one `Hangus` row per customer; credit after expiry books `Hangus` first; pausing while off stops expiry and switching back on gives at least 30 days. | ✅ `balance-expiry.test.ts` |
| TC-81 | `Saldo Akan Hangus` email (`16f`): ON by default while balance is on, sent once per `valid_until` ~30 days before, never on the credit day itself, re-eligible after a credit prolongs `valid_until`, skips invalid email addresses without looping, and `balanceDue` is O(1). | ✅ `balance-expiry.test.ts` |

## Notifications

- **Email** through the starter's `mail` plugin (own SMTP; off until configured). Buyer pages promise an email only
  while mail works and its template is on (`sendsEmail`); otherwise they say to keep the invoice page's address. Templates as in Berdu, each with a
  subject and a body using `{{ variable }}`: Pelanggan (Selamat Sudah Mendaftar, Reset Password), Order (Invoice,
  Pembayaran Terkonfirmasi, Order Dikirim, Order Ditolak, Order Sudah Direfund, Order Refund Ditolak, Order Akan
  Expired, Peringatan Belum Dibayar), Staf (Order Baru, Konfirmasi Pembayaran). "Kirim test email". Every send is in
  Riwayat Email. Staff actions that send mail have a "Kirim Email" tick, on by default.
- **WhatsApp**: named templates; on an order, a button opens `wa.me/<phone>?text=…` filled from a template (to the
  buyer or the dropshipper). No API.
- **Variables**: Berdu's names, so templates can be pasted in: `customer_name`, `customer_email`, `phone`,
  `order_id`, `order_date`, `order_time`, `order_link`, `confirm_payment_link`, `order_price`, `payment_method`,
  `payment_status`, `processing_fee`, `products`, `products_total`, `products_with_total`, `products_minus_discounts`,
  `product_N`, `product_N_name`, `product_N_variation`, `product_N_count`, `product_N_price`, `product_N_total`,
  `discounts`, `discounts_total`, `discount_N_name`, `discount_N_total`, `discount_shipping_total`, `shipping_cost`,
  `shipping_method`, `shipping_status`, `shipping_firstname`, `shipping_lastname`, `shipping_phone`,
  `shipping_province`, `shipping_city`, `shipping_district`, `shipping_address`, `shipping_zipcode`, `tracking_code`,
  `tracking_code_courier`, `customer_notes`, `staff_name`, `weight`; with "Paket A" also `review_link` (Berdu's) and
  `tracking_link` (ours). Unknown variables are left as typed. Spaces
  inside braces are optional (`{{order_id}}` works).

## Shipping

- **Regions**: provinces, cities/regencies, kecamatan, and postal codes per kecamatan, from an open dataset of
  Kemendagri codes, copied from the wilayah app into SQLite. A new store fetches it by itself, once, when staff first
  open Home (0.1.1); never for a visitor, and never over data that is there. Home names what is missing (region data,
  a courier) with a button. About 7,300 kecamatan; search uses a prefix/trigram index on a normalized name.
- **Rates (decided 2026-12-12): manual first.** Custom couriers with rates per region (all Indonesia, province,
  city, or kecamatan; flat or per kg), "Dihitung oleh Staf" (Menunggu Ongkir), and Ambil di Toko. The most specific
  matching region wins. Rates are computed on the server at checkout and again in the order write.
- **Weight**: sum of item weights (rule-resolved), rounded per the setting; volume weight used when larger.
- **Later: provider API** (`Kurir Indonesia`), e.g. Biteship (rates by postal code, many couriers), behind an
  interface so the checkout does not change: the key as a secret setting, results cached per (origin, destination,
  weight bucket) for a day, provider calls in the Worker route outside the Durable Object lock, the chosen rate
  re-validated at order time against the cache.

## Payments

Decided 2026-12-12: bank transfer only in the core (plus Bayar di Tempat for own delivery or pickup).

- **Bank transfer** with kode unik: the unique amount lets staff match a mutation quickly. The kode is reserved among
  unpaid orders in the same write that creates the order.
- **Buyer confirmation** moves the order to Bisa Dikonfirmasi; staff confirm (Terbayar) or reject the report (back to
  Belum Dibayar).
- **Pembayaran Online** (Duitku, `duitku.ts`, `online.ts`): no kode unik, at least Rp10.000. A signed callback, the buyer's
  return, or the alarm leads to a status question to Duitku; only its answer marks the order Terbayar.
  Only Duitku's answer closes a transaction: while it does not answer, the alarm keeps asking (up to hourly) and notes
  it on the order after 6 tries. A payment for an expired order still makes it Terbayar; stock that goes below zero is
  noted on the order.
- **Later**: automatic matching with a QRIS bridge.

## Import and export (migration from Berdu)

**Import** (Produk > Impor, Pelanggan > Impor) reads `.xlsx` or `.csv` in the browser and sends rows as JSON in
batches. Column order and names follow Berdu's sample files exactly:

- **Produk Baru**: Nama | Harga | Harga Coret | Kode Stok (SKU) | Stok | Deskripsi | Berat (`100g`, `1kg`) | Tags
  (`a, b`) | Gambar 1 … Gambar 6 (URLs, fetched into R2) | Grup Variasi 1 | Opsi Variasi 1 (`S,M,L`) | Grup Variasi 2 |
  Opsi Variasi 2 | Grup Variasi 3 | Opsi Variasi 3.
- **Update Harga**: ID | Nama | Opsi 1 | Opsi 2 | Opsi 3 | Harga | Harga Coret | Jumlah Minimal | Reseller | Harga
  Modal. One row is one price rule (empty Opsi = Apa Saja; Reseller = group name).
- **Update Stok**: ID | Nama | Opsi 1 | Opsi 2 | Opsi 3 | Stok | Kode Stok (SKU).
- **Update Berat**: ID | Nama | Opsi 1 | Opsi 2 | Opsi 3 | Berat.
- **Pelanggan**: Nama Depan | Nama Belakang | Telepon | Email | Tags. An existing email is updated.

Product codes from Berdu (`P-xxxxx`) are kept when given, so update files and checkout links keep matching. A
preview shows rows, errors per row, and what will be created or updated before anything is written.

**Export**: CSV (and XLSX) of orders, products (summary, prices, stock, weights in the import shapes), customers.

## Data model (outline)

All tables are prefixed `shopkit_`. Money is integer rupiah; weights integer grams; times UTC milliseconds, shown in
the store's time zone. Public codes (`P-…`, `C-…`) are random base-62 strings, unique.

- `products` (code, name, slug, description, visibility, type, category, tags, min/max qty, track_stock,
  allow_backorder, weight defaults and dimensions, payment/shipping method limits, SEO, position, timestamps).
- `product_images` (product, key in R2, position). `product_groups` (product, position 0–2, name).
  `product_options` (group, stable id, position, name).
- `price_rules` (product, reseller_group or null, position, opt1/opt2/opt3 nullable = Apa Saja, price,
  compare_at, cost, min_qty). `stock_rules` (product, position, opt1–3, sku, stock, warehouse). `weight_rules`
  (product, position, opt1–3, grams). Resolution is a pure function (`pricing.ts`) tested on its own.
- `stock_history` (rule, change, final, reason code, ref, actor, time).
- `categories`, `catalogs` (+ `catalog_products` or conditions JSON).
- `customers` (code, names, email, phone, type, password hash, reseller group, newsletter, tags, notes, first
  session). `customer_addresses`. `customer_sessions` (hash, customer, expires). `reseller_groups`.
- `orders` (number, secret, customer, contact snapshot, address snapshot, dropshipper, payment method, bank
  account, kode unik, subtotal, discount, shipping cost, total, refunded, statuses, stock_status, expires_at,
  paid_at, source, notes, staff notes, tags). `order_items` (product snapshot: name, variation text, sku, price,
  cost, weight, qty, shipped qty, returned qty). `order_discounts`. `order_shipments` (courier, service, resi, items,
  time). `order_payments` (buyer reports and confirmations). `order_events` (timeline: type, detail, actor, time).
  `order_counters` (period key, last number).
- `drafts` (+ items) or orders with a `draft` flag and their own counter (decide in Phase 6).
- `discounts` (type, value, conditions JSON, schedule, code, limits, use count) and `discount_uses`.
- `regions` (code, level, parent, name, normalized), `postal_codes` (kecamatan, code). Not in backups if loaded
  from the bundled asset (`rowlessTables`), since they can be reloaded.
- `rate_cache` (short-lived, `rowlessTables`). `templates` (email and WhatsApp).
- Paket B (planned): turnover, point periods and entries, rewards, balance entries, affiliates, commissions, payouts: see "Paket B", Data.
- Paket A: `reviews`; `products.review_count` and `review_sum`; `orders.tracked_at`; `couriers.tracking_url`.
- Settings through the starter's `settings.ts` (General, Pembayaran, Pengiriman, Tampilan options).

## Server shape

- One plugin `src/features/shopkit/`: migrations `shopkit_000N_*`, RPC methods `shopkit*`, `alarm` (expiry,
  reminders, mail retries via `deliverDue`), `serverApi` (`/api/webhook/duitku`, payment callbacks). Topic files: `products.ts`,
  `pricing.ts` (pure), `stock.ts`, `customers.ts`, `cart.ts`/`checkout.ts`, `orders.ts`, `discounts.ts` (pure
  evaluation + storage), `shipping.ts`, `regions.ts`, `templates.ts` (pure rendering), `reports.ts`, `imports.ts`.
- Admin pages under `routes/admin/…` (URL shapes above), storefront under `routes/public/…`, customer and checkout
  APIs under `routes/api/shop/…` with `access = 'public'`, admin APIs under `routes/api/admin/shopkit/…`.
- Images in R2 (binding `FILES`), copying `usecase/event`'s `media.ts` (type sniffing, size limit, random keys,
  removing unused keys) and its browser-side resize.
- Every check guarding stock, coupon limits, kode unik, and the write that depends on it run in one synchronous
  `write(...)`; no `await` between them.
- Rate limits on public writes (checkout, confirmation, customer login/signup, forgot password) with
  `reserveAttemptKeys`. Turnstile on checkout as a later setting.

## Acceptance (end of the core phases)

1. A product with Ukuran (M, L) × Warna (Hitam, Putih), rules "L → 90.000" then "Apa Saja → 85.000", stock 10 on
   "Apa Saja", reseller rule 70.000: the storefront shows 85.000–90.000, 90.000 for L, 70.000 to a reseller.
2. A guest checks out with region search, a courier rate, coupon BUKA10, and bank transfer; gets an invoice link with
   a kode unik total; stock moves according to "Kurangi stok ketika".
3. The buyer confirms payment with a proof image; staff see Bisa Dikonfirmasi, confirm, pack, ship with a resi; the
   buyer sees the status and tracking; emails go out when SMTP is set and appear in Riwayat Email.
4. A refund request is rejected with a reason; another order is refunded (Total Dikurangi Ongkir) and returned with
   "Kembalikan Stok"; Riwayat Stok shows each change with its reason.
5. A staff draft for an existing customer gets the computed shipping rate and becomes an order with the next number in the chosen
   format.
6. Berdu's sample Excel files import without edits; a Berdu checkout link opens a filled cart.
7. Two buyers racing for the last unit: one order succeeds, the other gets "stok habis"; no negative stock unless the
   product allows backorders.

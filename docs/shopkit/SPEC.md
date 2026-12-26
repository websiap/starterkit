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
| Afiliasi, Saldo Pelanggan, Poin Loyalitas, Smart Notif, Checkout Tertinggal, Order Custom Labels, Spesifikasi Produk | Later | |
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
= paid and shipped/delivered or none; **Gagal** = failed, rejected, cancelled, expired; **Selesai** = delivered or
(paid and none).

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
  "Kembalikan Stok").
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
Pengaturan Produk: default "Tetap bisa dibeli walau stok habis"; Setelah stok habis: Pertahankan / Sembunyikan
produk. Manajemen Order: **Kurangi stok ketika** Checkout / Konfirmasi Pembayaran (oleh Pembeli) / Konfirmasi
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

**Not included:** automatic tiers, points, DP, automatic discount cuts, retail price (HET) checks, deactivation after six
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

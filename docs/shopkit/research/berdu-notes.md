# Berdu exploration notes (2026-12-12, trial account berkah.berdu.pw)

Goal: personal clone on websiap-starterkit. Admin should feel like Berdu (same menu names, terms, URL patterns).
Buyer side: no need to copy Berdu, just neat, comfortable, easy.

## Admin menu
Home, Produk (Produk, Kelola Stok, Kategori, Katalog, Bundle*, Impor), Order (Order, Draft, Tertinggal),
Diskon, Pelanggan (Pelanggan, Segmen, Reseller), Pemasaran (Newsletter), Laporan (Penjualan, Page View,
Formulir Data, Riwayat Stok, Riwayat Email, Staf), Blog (Post, Kategori), Tampilan (Ringkasan, Ubah Tampilan,
Halaman Tambahan, Template Email, Template Print, Template), Apps, Pengaturan (General, Nama Domain,
Pembayaran, Pengiriman, Paket & Billing, Staf, Blocklist, Integrasi, Keamanan). *Bundle appears when app enabled.
URL patterns: /admin/product/list, /admin/product/new, /admin/product/edit/P-xxx, /admin/product/detail/P-xxx (per-product report),
/admin/order/list?tab=, /admin/order/detail/O-yymmdd000001, /admin/order/fullfill/O-..., /admin/order/return/O-...,
/admin/order/draft/new|list|edit/D-..., /admin/discount/new|edit/I-..., /admin/customer/new, /admin/customer/C-x/detail|edit,
/admin/reseller/new, /admin/dataform/new|edit|detail/b-..., /admin/settings/general, /admin/payment/banktransfer|cod|duitku...

## Product
Tabs: General, Variasi, Harga, Stok, Reseller (when reseller group exists).
General: Nama, Gambar, Deskripsi (rich), Visibilitas (Tersembunyi / Hanya via link), Kategori, Tipe (Fisik/Digital), Tags,
Harga, Harga Coret, Harga Modal, harga grosir (rules: Jumlah Minimal -> Harga Satuan, Harga Coret), Metode Pembayaran allowed,
Min/Max beli, Pre Order (Waktu proses hari, Down Payment: Tidak Ada/Opsional/Diharuskan) when app on,
SKU, Lacak stok, Stok, Tetap bisa dibeli walau habis, Berat (g/kg), dimensi -> berat volume, Metode Pengiriman allowed,
SEO (slug auto, hide from search, title, meta).
Variasi: groups (e.g. Ukuran, Warna) with ordered options; checkboxes Harga/Stock/Berat Bervariasi.
Harga/Stok/Reseller tabs: ORDERED RULES "first match wins": each row = option per group or "*Apa Saja", then values.
API mirrors this: /product/prices, /product/stocks, /product/weights as rule lists.
Per-product detail page = report (sales chart, by variation, by customer, by domain).
Kelola Stok: list per stock rule, Tambah/Setel qty, SKU, Gudang; Riwayat Stok.
Bundle: name, groups (Nama Grup, Opsional: Tidak / Opsional dicentang / tidak dicentang, products), Tipe Harga: Total Jumlah/Flat/Potongan/% .
Katalog: manual or by conditions (Nama/Harga/Tags/Kategori; Dimulai/Berakhir/Memuat/Tidak memuat).

## Address
Single search field "Provinsi, Kota, Kecamatan" (fuzzy, 3 chars), then Kode Pos select filled from kecamatan (+ "Tidak tahu").
Need Indonesian region data down to kecamatan + postal codes. Rates per kecamatan.

## Checkout (buyer)
3 steps: Informasi Pembeli > Metode Pengiriman > Metode Pembayaran. Right panel: items (qty +/-), Kode Kupon (shows matching
discounts as radio), subtotal, ongkir, total. Guest: email + newsletter tick; logged in: no email, name prefilled.
Fields: Nama, wilayah, Alamat, Kode Pos, Telepon, "Kirim sebagai dropshipper" (Nama/Telepon dropshipper).
Courier list with logos + service + price. Cart page simple (qty, remove, total, Checkout).
After order: /guest/order/O-...?secret=... invoice page: status badge, items, dropshipper, kirim ke, totals, bank info,
buttons Konfirmasi Pembayaran, Batalkan Order. After confirm: status Menunggu Konfirmasi, button Minta Refund.
Konfirmasi Pembayaran form: invoice no, waktu, ditransfer ke (bank select), bank asal, nama pemilik, jumlah, bukti (optional image).
Minta Refund: alasan + Ya/Tidak.
Akun Saya (/account): profile, Level Reseller, Ubah Password, Orders list. No address book.
Customer signup: Nama, Email, Password, newsletter. Login, Lupa password.

## Order (admin)
Payment status enum: Belum Dibayar, Bisa Dikonfirmasi, Sedang Diproses, Bayar di Tempat, Gagal, Terbayar, Ditolak, Dibatalkan,
Expired, Minta Refund (Ingin Refund), Telah direfund, Refund Ditolak, Menunggu Ongkir.
Shipping status enum: Belum Dikirim, Terkirim Sebagian, Semua Terkirim, Tidak Perlu, Semua Sampai, Sudah Dipacking,
Online Booking, Retur Dikirim, Retur Diterima, Menunggu Pickup.
Stock status: Telah Dikurangi / Belum Dikurangi (Kembalikan Stok / Kurangi stok).
Print status: Order Invoice, Packing Slip, Thermal Invoice (Tandai Sudah/Belum Print). Print menu: same 3.
List tabs: Semua, Aktif, Belum Dikirim, Sudah Dipacking, Terkirim, Belum Dibayar, Terbayar, Telah direfund, Berhasil, Gagal, Selesai.
Row: #no - name, actions (Kirim Barang, Tolak, Tandai Expired), total, payment badge, shipping badge, customer.
Detail: items, ongkir, total, Ubah Total, Edit Order, Duplikat, tab Laba ((harga-modal)*qty - diskon).
Actions by state: Tandai Terbayar (Ya/Tidak confirm), Tandai Expired, Tolak Order, Ubah Metode; with buyer confirmation:
row Waktu Transfer / Akun Tujuan / Akun Asal + Konfirmasi Pembayaran (dialog: invoice, jumlah, akun, waktu, Kirim Email,
Kirim sms ke dropshipper) / Belum Dibayar. Refund Order (Nilai: Total / Total Dikurangi Ongkir / Nilai Khusus, alasan,
kirim email, Ya/Tidak) -> Batalkan Refund. Buyer refund request -> Refund Order / Tolak Refund (alasan, email).
Kirim Barang page: Kirim Semua/Sebagian (per item qty), Kurir, Nomor Resi, email notif. After: Ubah Nomor Resi, Retur Barang,
Batalkan Pengiriman. Retur page: Retur Semua/Sebagian, kurir, resi, catatan -> Retur Dikirim -> Retur Diterima (Kembalikan Stok tick).
Refund does NOT restore stock.
Sidebar: Waktu Order, Link Invoice (copy), Catatan, Pelanggan (+grup reseller), Dropshipper, Expiry (peringatan, expired at),
Alamat (edit), Sumber Sesi (landing page, source URL, device, OS, IP, geo). Riwayat timeline with staff names.
Draft: products search + variant dialog, Jadwal (Expired Setelah, tanggal order), Pelanggan (from list or manual), Alamat
(auto from customer, Pilih Alamat), Berat (auto/khusus), live courier rates list, Gratis Ongkir, Metode Pembayaran,
Dropshipper, tags/notes. Buttons Buat Draft / Tetapkan Order (dialog: email, telepon, total, Kurangi stok, Kirim email).
Draft ids D-DR12120001. Order ids O-261212000001 (format setting).

## Discount
Types: Potongan Harga, % Diskon Produk, Potongan Harga per Produk, Dapat produk gratis, Gratis Ongkir, Potongan Ongkir, % Ongkir.
Conditions: Total Pembelian, Pelanggan Terpilih, Produk Terpilih, Metode Pembayaran, Kuantitas. Schedule. Kode Kupon,
Penggunaan Maksimal, Maksimal per Pelanggan. Tags/notes.

## Customers
Fields: Nama Depan/Belakang, Email, Telepon, Newsletter, addresses (modal), Tipe (Manual/Bisa Login/Tamu), Grup Reseller, tags, notes.
List tabs: Semua, Bisa Login, Tamu, Manual. Detail: Ringkasan/Order/Laporan, Login Sebagai Pelanggan, Ubah Password, Sesi Pertama.
Segmen: manual or conditions (Email/Telepon/Tags/Tipe/Newsletter/Waktu Pendaftaran; ada/tidak ada).
Reseller group: name + notes only. Pricing in product Reseller tab (same rule model).

## Formulir Data
Admin: Nama, Status list (name+color, default), Rotasi Staf (Tidak Ada/Sama Rata/Custom), Kewenangan (staff access all/own),
Visibilitas (public data fields), Kumpulkan IP; tabs Template WhatsApp (named templates), Email autoresponder (Target Data field,
subject, section editor), Kegiatan (Pendaftaran Reseller + grup [requires login] / Pendaftaran Afiliasi / Tag Pelanggan).
Submissions list per status tab, WA button on phone.
Page section "Formulir Pengumpulan Data": field types Judul Pembatas, Garis, Ruang Kosong, Teks, Teks Panjang, Email, Telepon,
Seleksi, Checkbox, Multi Seleksi, Angka, Harga, Counter, Rating, Lokasi Kecamatan, Tarif Pengiriman, Peta, Gambar, Tanggal,
Jam & Menit, Google Calendar; Diharuskan, placeholder, default, conditions show/hide. Submit button: Masukkan ke Berdu (form) /
Google Sheets / Kirim ke WhatsApp; Fire Event pixel. After submit: message or redirect.
Bug-ish: kegiatan reseller without group -> buyer sees "Tidak Ditemukan".

## Settings General
Nama Toko, Email asal, Mata Uang, Bahasa, Zona Waktu, store address (wilayah). Pengaturan Produk: default buy when out of stock,
after out of stock: Pertahankan / Sembunyikan. Kurangi stok ketika: Pengiriman Order / Konfirmasi Pembayaran (Pembeli) /
Konfirmasi Pembayaran (Staf) / Checkout. Expired Setelah (2 jam..30 hari), Peringatan Expired. Nomor Invoice: Prefix, Format
(YYMMDD000001, YYMMDD0001, YYMM0001, MMDD0001, YY0001, MM0001, 0001, 1), Nomor mulai. Order Belum Dibayar: Kirim Pengingat.
Payments: Bank Transfer (bank, nama, nomor, instruksi, Kode Unik +/- max), COD (per courier), iPaymu, PayPal, Duitku, Indodana,
Midtrans. Metode Pilihan setting. Shipping: Kurir Indonesia (per courier services on/off, weight rounding), custom couriers
(Dihitung di Checkout / oleh Staf, per region, rates), Same Day (distance), Dropship AWB.
Staff permissions: granular per action (see staff edit). Agen MCP = staff for AI agent, starts with no permissions.

## Apps of note
Template WhatsApp variables: customer_name, phone, customer_email, order_id, order_date, order_time, order_link,
confirm_payment_link, review_link, order_price, tracking_code, products, products_total, product_N(_name/_variation/_count/
_price/_total), discounts, discounts_total, discount_N_name/_total, shipping_cost, shipping_method, shipping_province/city/
district/address/zipcode, customer_notes, payment_method, processing_fee, staff_name, weight. Syntax {{ var }}.
CS Rotator (WA, distribution, {{ cs_name }}), Pembagian Tugas Order (same customer same staff, distribution, schedules),
Spam Check (IP thresholds), Captcha (Cloudflare), Speed Boost, PWA, Pre Order, Bundle, Pengiriman Digital (send when paid),
Rating & Review, Multi Gudang, Afiliasi, Saldo Pelanggan, Poin Loyalitas, SMTP sendiri, Email Inbox, Smart Notif,
Order Custom Labels, Spesifikasi Produk, File Upload, Checkout Links, Custom HTML/Script/Font, Multi Bahasa, Google Merchant.

## Migration
Data Exporter: export Order/Produk(Ringkasan, Harga, Stok, Berat)/Pelanggan/Transaksi Afiliasi/Saldo; import Pelanggan/Produk
(sample file). On trial the Download button sent no request (format unseen).
Public API https://api.berdu.id/v0.0 (beta), HMAC auth, owner grants permissions via link, cursor pagination; endpoints for
product (+variations/options/prices/stocks/weights), order (list/detail/timelines, pack/unpack/fulfill), customer, reseller-tier,
warehouse, blog. Webhooks: order.new, order.delete, order.update.paymentStatus, order.update.shippingStatus.

## Import formats (sample xlsx saved in scratchpad/berdu/samples/, columns fixed order)
- Produk Baru: Nama | Harga | Harga Coret | Kode Stok (SKU) | Stok | Deskripsi | Berat ("100g") | Tags ("hot, new") |
  Gambar 1..6 (URL) | Grup Variasi 1 | Opsi Variasi 1 ("S,M,L,XL") | Grup Variasi 2 | Opsi 2 | Grup Variasi 3 | Opsi 3. Max 3 groups.
- Update Harga: ID (P-xxx) | Nama | Opsi 1 | Opsi 2 | Opsi 3 | Harga | Harga Coret | Jumlah Minimal | Reseller | Harga Modal
  (one row = one price rule; Jumlah Minimal = grosir tier; Reseller = group name).
- Update Stok: ID | Nama | Opsi 1..3 | Stok | Kode Stok (SKU). Update Berat: ID | Nama | Opsi 1..3 | Berat.
- Pelanggan: Nama Depan | Nama Belakang | Telepon | Email | Tags. Match by email -> update, else create.
- Product import page also offers Shopee, Tokopedia, Bukalapak, AliExpress, Web (scrape) importers.
- Sample files are generated client-side (blob); export Download did nothing on trial.

## Checkout Links
Admin picks products+variant+qty and coupon -> URL
/checkout/new?p[0][id]=P-7gFhC&p[0][v]=0:2,1:2&p[0][c]=1&d=BUKA10  (v = groupIndex:optionId pairs, c = qty, d = coupon).
Warning: deleting product/variation breaks link. Accepting this URL format keeps migrated links working.

## Affiliate (Program Afiliasi)
Sources: the admin forms of a trial store (2026-12-12, and again on 2026-12-31 on a fresh store; forms only, nothing saved) and Berdu's
help center, https://help.berdu.id/id/category/afiliasi-1ioajoy/ (4 articles, dated August 2022, read 2026-12-31).
- App settings (Apps > Program Afiliasi): Aktif, Query Code (default "affiliate", i.e. `?affiliate=CODE`), Pemisah Kode Kupon (default "-";
  "=" gives errors).
- Programs in Pelanggan > Afiliasi, at /admin/affiliate/list|new: Nama Afiliasi, Masa Aktif (hari, attribution window, default 30), Pembayaran
  Minimal (Rp), Tanggal Pencairan (Tidak Ada or 1 to 31), Komisi rows: Nama, Target (Order / Order tanpa diskon ongkir / Produk / Katalog
  Produk / Kategori Produk / Daftar Baru / Formulir Data Terkumpul), Komisi (%). "Ketentuan Baru" adds a row.
- Who joins: staff edit a customer who can sign in and choose the program; or a form with the Kegiatan "Pendaftaran Afiliasi".
  (/id/article/membuat-afiliasi-tzlrex/)
- Link: any page of the store + `?` (or `&`) + query code + `=` + the customer's affiliate code. The affiliate signs in, opens "lihat
  afiliasi", and uses "Buat Link". (/id/article/affiliate-link-untuk-kembangkan-bisnismu-1tqqu3l/)
- Coupon: a discount with the ticks "kupon" and "afiliasi"; the buyer types coupon code + separator + affiliate code. The code is on the
  customer's detail page. (/id/article/kupon-diskon-untuk-affiliate-marketing-11tos23/)
- Payout: for the month before (earned in August, paid in September), on the set date, once the minimum is reached; the amounts are in
  Laporan. (/id/article/pencairan-afiliasi-dan-laporan-transaksi-172rrlf/)
- Export has "Transaksi Afiliasi".
- Seen in a trial store with sample data (2026-12-31, by the orchestrator):
  - A commission exists only once the order is marked Terbayar (nothing shows before), and is then "Valid" and payable at once: 10% of
    Rp100.000 = Rp10.000. Staff can Tandai Invalid, rename it, and add one by hand ("Penghasilan Baru": name, amount, date).
  - The order page shows Dari Afiliasi, Kode Afiliasi, and Pertama Dilihat.
  - Program tabs: Transaksi, Pelanggan, Pencairan, Dapat Dicairkan.
  - The customer's page in admin: Program, Kode, bank, number, owner's name; totals Saldo, Total, Bulan Ini, Bulan Lalu; tabs Saldo,
    Penghasilan Afiliasi, Pencairan Afiliasi.
  - The affiliate, at `/account/affiliate`: balance, code, program, bank, Ubah Pengaturan, Buat Link (Link Asal to Link Afiliasi), totals of
    this month, last month, and all, a chart per day, commissions (date, name, amount, state), and payments. No buyer and no order number.
- Not seen: last or first click when there are several, what a refund does to a commission.

## Saldo Pelanggan & Poin Loyalitas
Sources: the same forms, and the changelog of 24 June 2023, https://changelog.berdu.id/blog/24-juni-2023 (read 2026-12-31). The app is
marked "alpha" in Berdu.
- Saldo (Apps > Saldo Pelanggan, tab Saldo Pelanggan): Nama Saldo Pelanggan, "Ijinkan pembayaran sebagian di checkout", Kewenangan > Ubah
  Saldo Pelanggan (per staff). A store may have several. It must also be switched on as a payment method in Pengaturan > Pembayaran.
- Poin Loyalitas (tab Loyalti Poin): Nama, the Saldo it credits, Target (Produk dikurangi diskon / Produk saja / Flat), Poin, %, Batasi
  dengan Kondisi (Total Pembelian, Metode Pengiriman, Lokasi Pengiriman, Pelanggan Terpilih, Produk Terpilih, Metode Pembayaran),
  Jadwal (start, end, or Tidak ada batas waktu), Tags, notes. **No field for expiry of points, none for a waiting time.**
- Points go into the balance at once when an order is marked Terbayar, only for a signed-in customer. Marking it unpaid takes
  them back.
- Checkout: balance lower than the total: a tick "Gunakan poin" lowers the amount to pay. Higher: the balance is one of the payment
  methods and pays everything. Cancelled, expired, or rejected orders give the used balance back.
- Seen in a trial store with sample data (2026-12-31, by the orchestrator): the staff dialog has Setel / Tambah / Pengurangan, Deskripsi, and
  a note for admins; the history has Waktu, Saldo Akhir, Delta, Alasan, Deskripsi, Catatan. At checkout a balance below the total shows the
  tick "Gunakan Saldo Uji (Rp 25.000)" above the payment methods. Partial payment: "Tidak mensupport pre-order".
- Berdu also has top-up by the customer. Not seen: a refund of an order paid with a balance.

## Other apps
- Smart Notif: Nama, Pemicu (Order Baru, Order telah dibayar/dipacking/Terkirim, Upaya Pengiriman, Order telah sampai,
  Masalah pada Pengiriman, Login Pelanggan, Pendaftaran Pelanggan), Tunggu Setelah N (detik..tahun), Kondisi, tab Email (Aktif + email editor).
- Order Custom Labels: label sets with Status list (name+color) and default; filterable in Laporan Penjualan.
- Spesifikasi Produk: named spec table (rows), attached to products, shown via page section.
- Multi Gudang: warehouses with name + address (wilayah); stock per warehouse.
- Blocklist: Email (no mail sent) or IP (beta).
- Custom courier: Nama, Tarif (Dihitung di Checkout / oleh Staf), rates per region ("Ke seluruh penjuru Indonesia" + Tambah Wilayah),
  Gambar, Catatan (shown at checkout), Tersembunyi.
- Keamanan: failed staff logins log. Domain: custom domains, primary. Paket: trial quotas products 20, emails 40, staff 1.

## Templates
Email templates (each: subject + section editor + variables, "Kirim test email"):
 Pelanggan: Selamat Sudah Mendaftar, Konfirmasi Newsletter, Reset Password, Ubah Email.
 Order: Invoice, Pembayaran Terkonfirmasi, Order Dikirim, Order Ditolak, Order Sudah Direfund, Order Refund Ditolak,
 Order Akan Expired, Peringatan Belum Dibayar (1), Checkout Tertinggal. Staf: Order Baru, Konfirmasi Pembayaran, Dibayar Melalui Gateway.
 Email variables add: assigned_staff_name, discount_shipping_total, down_payment_remaining, down_payment_value,
 last_tracking_date/status/time, payment_status, products_minus_discounts, products_with_total, shipping_firstname/lastname/phone,
 shipping_status, tracking_code_courier, va_number.
Print templates: Order Invoice, Packing Slip, Invoice (Thermal), JNE (Online Booking). Editor: 2 columns of sections
 (Pengirim, Penerima, Barang, Gambar, Teks, Ruang Kosong, Barcode), width, Bulk Print (2 Kolom / Satu per halaman), zoom.
Riwayat Email: per message recipient, STAF tag, status (SUDAH SAMPAI / GAGAL), subject, time, detail page.
Riwayat Stok: product, rule (* / *), time, reason (Checkout #, Retur order #, Draft ditetapkan #, Staf edit produk), change, final stock.
Laporan Staf: drafts finalized per staff, order assignment share.
Newsletter: section email editor, Dari Email, Kirim Ke (Daftar Khusus / Segmen / subscribers / Semua Pelanggan), Jadwalkan.

## Storefront pages
/ (page builder), /product/<slug>, /product/category/ (sort Terbaru/Harga Tertinggi/Terendah), /cart, /checkout,
/payment/confirm (standalone confirm form + bank list), /account, /signup, /login, /blog, /guest/order/O-..?secret=.
Page builder: tabs Konten / Desain / SEO / Global (width, font, favicon) / Riwayat (versions), device preview.

## Plan-locked on trial
Checkout Tertinggal settings, Duitku credit card, COD (paid users), export download(?).

## Dummy data created
Product Kaos Polos (M/L x Hitam/Putih, L=90k, else 85k, reseller 70k), BCA account, customers Budi (manual), Siti (guest),
Rina (login, Reseller Silver), coupon BUKA10, form Pendaftaran Reseller + page /daftar-reseller, orders #1 (refunded+returned),
#2 (Rina, refund rejected), #3 (from draft, unpaid). Apps Pre Order + Bundle enabled. Affiliate app setting Aktif ticked (no program created).

## Pre Order (tried on the trial store, 2026-12-14)

- Product form (General tab, app Pre Order on): checkbox **Pre Order**, **Waktu proses (Hari)**, **Down Payment**
  (Tidak Ada / Opsional / Diharuskan). With a DP: **Nilai Down Payment** = Harga Tetap (Rp) / Persentase (%) /
  Harga Bervariasi (value set per price rule, "Lihat tab Harga"). Stok keeps "Tetap bisa dibeli walau stok habis".
- Product page: badge **PRE ORDER: 7 hari**; a **Pembayaran** choice **Down Payment / Full Payment** (Opsional) or only
  Down Payment (Diharuskan), picked per cart line before Beli Sekarang / Tambah ke Keranjang.
- Checkout: the line shows "DP: 25.500" (30% of Rp85.000, per unit price); the summary shows Down Payment (DP),
  Sisa Pembayaran, Total. Shipping goes into Sisa Pembayaran (DP 25.500, sisa 69.500, total 95.000). Only Bank Transfer
  was offered (COD was off on the trial, so whether DP excludes COD is unknown). No kode unik visible on the trial.
- Order created as Belum Dibayar with expiry as usual; invoice shows Down Payment (DP) Rp25.500 as what to pay now,
  with Konfirmasi Pembayaran. Stock reduced at checkout (store setting).
- Admin order detail: a **Down Payment (DP)** box (amount, Status Belum Dibayar, **Tandai Terbayar**, **Ubah Nilai**)
  under the payment status. Tandai Terbayar opens a confirm modal (Order, Down Payment, "Apa kamu yakin?" Ya/Tidak).
  After it: payment status **Down Payment** (orange badge); DP box Terbayar with Waktu and a **Belum Dibayar** (undo)
  button; a dashed **Sisa Pembayaran** box (Rp69.500, Belum Dibayar, Tandai Terbayar); the Expiry panel is gone;
  Tandai Expired / Tolak Order / Ubah Metode are no longer shown; Kirim Barang stays available. History:
  "Down Payment (DP) ditandai sebagai terbayar oleh staf <name>". No email was logged for the DP.
- Buyer invoice after DP: status Down Payment, rows DP and Sisa Pembayaran, button **Selesaikan Pembayaran** ->
  `/order/payment/complete/O-..?secret=` (Nomor Invoice, Nilai = sisa, Metode Pembayaran, Selesaikan Pembayaran) ->
  for Bank Transfer, the Konfirmasi Pembayaran form with `amount=<sisa>`.
- Not tried: Full Payment on a PO product, carts mixing PO and ready stock, the email templates for DP/sisa, Duitku for
  either part, marking the sisa paid. Dummy order O-261214000001 (Uji Pre Order, DP paid) is left on the trial; the
  product Kaos Polos Katun Combed 30s was set back to no Pre Order.

## Apps pages for promotion and trust (read on the trial store, 2026-12-26)

Page text only (labels and fields); nothing was changed or tried in the store.

**Two dates.** The trial store's plan has ended and the store will be deleted around 2027-01-01, so whatever still has to
be checked there must be checked before that. Berdu announced the end of its Shopee integration in September 2026: one
more reason to keep marketplace importers out.

- **Rating & Review** (`/admin/app/productRating/edit`): one switch, **Aktif**, and a tutorial link. Nothing about who may
  review, when, moderation, photos, or replies. Shopkit's rules for reviews are therefore **our own design**, not Berdu's.
  The only other trace is the WhatsApp variable `review_link`.
- **Facebook Pixel** (`facebookPixel`): several pixels, each a name and an id; **Auto PageView**; **Produk Katalog Feed**
  (several). Berdu says it records by itself: PageView, ViewContent (product page), Search, AddToCart, AddPaymentInfo
  (checkout finished), **Purchase (the buyer's first payment confirmation)**, and Lead (a new account).
- **Tiktok Pixel** (`tiktokPixel`): several, name and id; Auto PageView. No event list on the page.
- **Google Analytic** (`googleAnalytic`): an empty list with Tambah; its fields were not opened.
- **FB Conversion API** (`fbConversionApi`): events sent from the server, a separate list, empty on the trial.
- **Google Merchant** (`googleShopping`): **Aktif**, **Feed Password**, and a button for a random password. What the feed
  holds for variations or hidden products is not said.
- **Google Webmaster** (`googleWebmaster`): a list with Tambah (site verification, by its name and tutorial).
- **Checkout Links** (`checkoutLinks`): product search, **Kode Kupon**, the resulting **Link Checkout**, and **Copy Teks**. No
  list of links made before.
- Seen beside them, not part of this work: Page Script (own scripts, with a warning that they may break the store), PWA
  (name, start URL, icon, splash screen), Web Push, Notifikasi Chat, Barcode Scanner, Moota (transfer checks: push URL and
  API token), File Upload (pdf, xlsx, docx, ppt under 20 MB; quota 40), Dropship AWB, Open for Importer.
- Laporan > Staf is a page with a date range. Laporan > Page View and Pengaturan > Blocklist answered "Page Not Found" on
  this day; both existed on 2026-12-12, so probably because the plan ended.

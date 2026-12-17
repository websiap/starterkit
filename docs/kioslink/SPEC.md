# Kioslink: requirements and design

Status: approved by the user on 2026-12-16.

Kioslink is a self-hosted "link in bio" storefront for one creator per installation: a mobile page made of blocks, selling digital products with automatic payment or bank transfer. The reference product is lynk.id (behaviour only, never its code, text, images, themes, name, or logo); observations in [`research/lynk-id.md`](research/lynk-id.md). Build order: [`PLAN.md`](PLAN.md). Screens: [`prototypes/`](prototypes/index.html); this file wins on any disagreement.

## 1. Scope

Version 1:

- Storefront with pages and blocks: image, text, link, video, social links, digital product.
- Block editor with a phone preview, and appearance settings.
- Checkout without an account; payment by Duitku or bank transfer; free products.
- Orders, vouchers, buyer emails, Area Pembeli with email codes.
- Basic statistics.

Later (planned, not in version 1): events with tickets and check-in, video courses, blog, appointments, supports, affiliate links, email and phone collection, physical products; cart; product add-ons, flash sale, reviews; landing page builder; Meta Pixel, GA4; public API and webhooks; importing products through lynk.id's Open API; staff accounts.

Out of scope unless the user asks: a multi-creator platform, holding money for others, a cross-seller affiliate catalogue, clip campaigns, hosting video, WhatsApp or Instagram automation, follower counts.

### Where we deliberately differ from the reference

- One creator per installation: the storefront is at `/`, not `/<username>`; no platform fee, plans, balance, or withdrawals. Money goes to the creator's own Duitku account or bank account.
- Custom domain is set in the Cloudflare dashboard and is free of any plan.
- Social links are links only.

## 2. Roles and access

| Role | Sees | Changes |
|---|---|---|
| Creator (starter role `admin`) | Everything under `/admin` | Everything |
| Buyer (email session) | Their own paid and unpaid orders and their products in Area Pembeli | Own session |
| Visitor | Visible pages and blocks; an order page with its number and secret | Creates an order; reports a transfer |

- `home` and `notes` are disabled. `/app` redirects to `/admin`. Public sign-up stays closed; buyers are never starter accounts.
- A buyer reads only orders whose email equals their session's email. Anything else answers 404.

## 3. Data model

All tables start with `kios_`.

- `kios_profile` (one row): display name, about, avatar key, banner key, social links (JSON), theme (JSON).
- `kios_pages`: slug (unique), title, position, visible. The home page always exists and cannot be deleted or hidden.
- `kios_blocks`: page, type (`image|text|link|video|social|product`), position, visible, highlight, wiggle, show_from, show_until, data (JSON), product (only for `product`).
- `kios_products`: code (unique, 12 random `a-z0-9`), title, description (sanitised HTML), image key, price type (`fixed|pwyw`), price, compare price, minimum and suggested price, stock (null = unlimited), max per order, button label, questions (JSON), success message, deleted_at.
- `kios_product_files`: product, position, kind (`upload|link`), name, R2 key or URL, size.
- `kios_orders`: number `KL-YYMMDD-NNNN`, secret, email, name, phone, answers (JSON), subtotal, discount, voucher code, unique code, total, method (`online|transfer|free`), bank account snapshot, status (`pending|reported|paid|cancelled|expired`), note, expires_at, paid_at.
- `kios_order_items` (title, price, quantity snapshot), `kios_order_events` (timeline).
- `kios_online_payments` (Duitku reference, state, next check).
- `kios_bank_accounts`, `kios_vouchers`, `kios_voucher_products`.
- `kios_buyer_codes`, `kios_buyer_sessions`: hashes only, short-lived (`rowlessTables`).
- `kios_stats_daily`: (day, kind, target) primary key, count.

## 4. Storefront

- `/` is the home page; other visible pages are tabs at `/h/:slug`. The header has the creator's avatar, name, about, social links, and a product search.
- Blocks show in `position` order. A block shows only when visible and now is inside its show window.
- A product block links to `/p/:code`. A deleted product, or one whose block is hidden or outside its window, answers 404 at `/p/:code` and at checkout.
- Server-rendered; JavaScript only for checkout, the Area Pembeli forms, product search, and the view and click beacon.
- Works at 360 px; desktop shows the same column, centred.

## 5. Halaman Saya (block editor)

`/admin/halaman`: page tabs, **Tambah blok**, the block list with drag to reorder, and a live phone preview (below the list on a narrow screen).

- **Tambah blok** groups: Dasar (Gambar, Teks, Link, Video, Sosial) and Jualan (Produk Digital).
- Block menu: Tampilkan/Sembunyikan, Sorot, Efek goyang, Statistik, Salin link checkout (product), Duplikat, Pindahkan ke halaman, Hapus.
- Duplicating a product block makes a new product (new code, same files and fields, stock copied).
- Deleting a product block deletes the product softly; existing orders and buyers' access stay. The confirmation says so.
- After a product is saved, a dialog shows **Link Produk** and **Link Checkout** with copy buttons.
- Up to 10 pages. Error: "Maksimal 10 halaman."

Block fields and rules:

| Block | Fields | Errors |
|---|---|---|
| Gambar | image (JPG, PNG, WebP, GIF, ≤ 2 MB), title, URL | "Gambar lebih besar dari 2 MB." |
| Teks | formatted text, text colour, background colour | "Teks wajib diisi." |
| Link | title, URL, thumbnail, layout (`default`, `besar`), show window | "Alamat link harus diawali http:// atau https://." |
| Video | YouTube or TikTok URL, shown as an embed | "Hanya link YouTube atau TikTok." |
| Sosial | the social links of the profile | |
| Produk Digital | section 7 | |

Formatted text keeps headings, paragraphs, lists, links, images, tables, and inline styles. Scripts, event handlers, iframes, forms, and `javascript:` URLs are removed on the server before saving.

## 6. Tampilan

`/admin/tampilan`: avatar, banner, name, about, social links, a theme preset (own designs), background (flat colour, gradient up or down, image), button style (fill, outline, hard shadow, soft shadow) and shape, button and text colours, font (a small self-hosted set), with the phone preview.

## 7. Digital products

Form in this order: image, title (≤ 100), description, files or links, price, quantity, button label (default "Beli Sekarang"), show window, success message, block layout (`default`, `grid`, `besar`, `ringkas`), questions for the buyer (up to 5; name and phone are built in and can be on, required, or off).

- At least one file or link. Error: "Tambahkan minimal satu file atau link."
- Up to 10 files and links; an uploaded file is at most 25 MB and lives in R2 (`FILES`). Error: "File lebih besar dari 25 MB."
- Price: `fixed` (0 = free, or ≥ Rp1.000) with an optional higher compare price shown struck through; or `pwyw` with a minimum (≥ 0) and a suggested price. Errors: "Harga minimal Rp1.000 atau 0 untuk gratis.", "Harga coret harus lebih tinggi dari harga jual."
- Stock is optional. A sold-out product shows "Stok habis" and refuses orders.
- An optional maximum per order. Error: "Maksimal x per pesanan."
- A title is required. Error: "Judul wajib diisi."

## 8. Checkout

`/p/:code/checkout`, one page: product and quantity, email (required), the built-in and custom questions, voucher, summary (subtotal, diskon, kode unik, total), payment method, consent checkbox, button "Beli Sekarang - Rp x".

- The server computes every amount; it never accepts a price except a `pwyw` amount, which must reach the minimum. Error: "Minimal pembayaran Rp x."
- Errors: "Email tidak valid.", "Stok tidak mencukupi.", "Pilih metode pembayaran.", "Setujui syarat terlebih dahulu.", "<question> wajib diisi."
- The order, its stock reservation, voucher use, and unique code are written in one write.
- A total of 0 makes a `paid` order at once, method `free`.
- Order creation is rate limited per client and per email. Error: "Terlalu banyak percobaan. Coba lagi nanti."
- Selling needs email set up (Pengaturan > Email). Until then product pages show "Toko belum menerima pesanan."
- An unpaid order expires after the creator's setting (default 24 hours, 1 hour to 7 days); stock and voucher use are released.

## 9. Payments

`/admin/settings/payment`: Duitku (merchant code, API key as a secret setting, sandbox or production, test button), bank accounts (up to 10), unique code on or off, expiry.

- A method is offered only when configured. Online payment needs a total of at least Rp10.000.
- **Duitku**: the buyer is sent to Duitku's page. A signed callback, the buyer's return, or the alarm leads to a status question to Duitku; only its answer marks the order paid. A callback with a wrong signature answers 400 and changes nothing. While Duitku does not answer, the alarm keeps asking, up to hourly.
- **Transfer**: total includes a unique code (1 to 999) not used by another unpaid order of the same amount. The order page shows the account and exact amount. The buyer presses "Sudah Transfer" with sender name and bank; the order becomes `reported`. The creator confirms (`paid`) or rejects (back to `pending`). A `reported` order does not expire.
- A payment that arrives for an expired order still makes it `paid`; stock below zero is noted on the order.
- `paid` happens once: a repeated callback or confirmation changes nothing and sends no second email.

## 10. Orders and email

`/admin/pesanan`: tabs Semua, Menunggu, Perlu Konfirmasi, Lunas, Batal/Kedaluwarsa; search by number or email; filter by date and product; detail with timeline, note, confirm or reject, cancel an unpaid order, resend the access email; CSV export.

- `/pesanan/:number?s=<secret>`: status and payment instructions. It never shows files or links. A wrong secret answers 404.
- Emails through the starter's outbox: order created (with instructions, unless free), paid (link to Area Pembeli), and to the creator a new-paid-order and a transfer-reported notice.

## 11. Area Pembeli

`/member`: enter email, receive a 6-digit code, then "Pembelian Saya": paid orders' products with their files and links, and unpaid orders with their order page.

- The answer to a code request is always "Jika email ini punya pesanan, kode sudah dikirim."; a code is sent only to an email that has an order.
- A code lives 10 minutes, works once, and allows 5 wrong tries. Error: "Kode salah atau kedaluwarsa."
- Code requests are limited per email and per client.
- The session is an HttpOnly cookie for 30 days; logout ends it.
- Uploaded files download through the Worker, only for a session whose email has a paid order with that product. Otherwise 404.

## 12. Vouchers

`/admin/voucher`: name, code (unique, `A-Z0-9`, 3 to 20), percentage (1 to 100, optional maximum) or nominal, minimum purchase, quota (optional), start and end, all products or selected ones, shown on the product page and checkout or private.

- Errors at checkout: "Voucher tidak ditemukan.", "Voucher sudah tidak berlaku.", "Kuota voucher habis.", "Minimal belanja Rp x.", "Voucher tidak berlaku untuk produk ini."
- One voucher per order. The discount never exceeds the subtotal.
- Errors in the form: "Nama wajib diisi.", "Kode 3 sampai 20 huruf atau angka.", "Kode sudah dipakai.", "Persentase 1 sampai 100.", "Nominal potongan wajib diisi.", "Tanggal berakhir harus setelah tanggal mulai."

## 13. Beranda and Statistik

- Beranda: views, clicks, paid orders, revenue (7 and 30 days), the store link with copy and share, and a setup checklist (email, payment, first product).
- `/admin/statistik`: views and clicks per day, clicks per block, sales, revenue, and per product views, sold, amount, conversion; 7, 30, 90 days.
- A view or click is one upsert into `kios_stats_daily`, sent by a beacon; no visitor data is stored. Days follow the store's time zone.

## 14. Decisions (user, 2026-12-16)

1. **One installation per creator.**
2. **Name: Kioslink.**
3. **Version 1 is the core: pages, blocks, digital products, checkout, orders, vouchers, basic statistics.** Events, courses, and the rest come later.
4. **Payment is Duitku plus manual bank transfer.**
5. **Buyers reach purchases through Area Pembeli with an email code from version 1.**
6. **Product files are uploaded to R2 or given as external links.**
7. **lynk.id sellers should feel at home.**
8. **Admin labels are Indonesian, in the reference's menu order.** Grouped (user, 2026-12-17): Menu (Beranda, Halaman Saya, Tampilan, Statistik), Penjualan (Pesanan, Pembayaran, Voucher), Sistem (the starter's pages).
9. **No cart in version 1: one product per order** (the tables allow more items).
10. **The text block takes sanitised HTML.**
11. **Add-ons, flash sale, and reviews come after version 1.**
12. **Transfer confirmation takes no proof image.**
13. **Free products are allowed and need only an email.**

## 15. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | A visitor sees only visible blocks inside their show window, in order, on visible pages. |
| TC-02 | The home page cannot be deleted or hidden; an 11th page is refused. |
| TC-03 | Text block HTML loses scripts, handlers, iframes, forms, and `javascript:` URLs; styles stay. |
| TC-04 | Link and video URLs outside the rules are refused with their messages. |
| TC-05 | Duplicating a product block makes a separate product; deleting one keeps orders and buyer access. |
| TC-06 | Product rules (files required, price, compare price, file size) refuse with their messages. |
| TC-07 | A hidden, deleted, or out-of-window product answers 404 on its page and at checkout. |
| TC-08 | The server computes totals; a client price is ignored; `pwyw` below the minimum is refused. |
| TC-09 | Two orders for the last stock: one succeeds. Expiry releases stock and voucher use. |
| TC-10 | Voucher rules each refuse with their message; the discount never exceeds the subtotal. |
| TC-11 | A free order is `paid` at once. Without email set up, ordering is refused. |
| TC-12 | Two unpaid transfer orders of the same amount never share a unique code. |
| TC-13 | A Duitku callback with a wrong signature changes nothing; a right one marks paid only when the status answer says paid. |
| TC-14 | Paying twice (callback and alarm) sends one email; a late payment of an expired order makes it paid with a note. |
| TC-15 | A reported transfer does not expire; confirm and reject move the status as described. |
| TC-16 | The order page needs the right secret and never shows files or links. |
| TC-17 | A code request answers the same for known and unknown emails; only known ones get mail. |
| TC-18 | A code expires, works once, and stops after 5 wrong tries. |
| TC-19 | A buyer sees and downloads only their own paid products; others answer 404. |
| TC-20 | Admin APIs refuse visitors and buyer sessions. |
| TC-21 | Views and clicks add to daily counts in the store's time zone. |
| TC-22 | (browser) A creator adds a link and a product, a buyer pays by transfer, the creator confirms, the buyer downloads; at desktop width and 360 px. |
| TC-23 | Saved appearance shows on the storefront; a colour or preset outside the allowed values is refused. |
| TC-24 | Too many order attempts from one client or email are refused with the message. |
| TC-25 | The order list filters by status, search, date, and product, and its CSV export holds the same orders. |

Plus: `bun run check` and `bun run test` pass.

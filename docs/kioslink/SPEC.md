# Kioslink: requirements and design

Status: version 1 (sections 1 to 15) approved by the user on 2026-12-16. Version 2 (sections 16 to 26) approved by the user on 2026-12-26.

Kioslink is a self-hosted "link in bio" storefront for one creator per installation: a mobile page made of blocks, selling digital products with automatic payment or bank transfer. The reference product is lynk.id (behaviour only, never its code, text, images, themes, name, or logo); observations in [`research/lynk-id.md`](research/lynk-id.md). Build order: [`PLAN.md`](PLAN.md). Screens: [`prototypes/`](prototypes/index.html); this file wins on any disagreement.

## 1. Scope

Version 1:

- Storefront with pages and blocks: image, text, link, video, social links, digital product.
- Block editor with a phone preview, and appearance settings.
- Checkout without an account; payment by Duitku or bank transfer; free products.
- Orders, vouchers, buyer emails, Area Pembeli with email codes.
- Basic statistics.

Later (planned, not in version 1): events with tickets and check-in, video courses, blog, appointments, supports, affiliate links, email and phone collection, physical products; cart; landing page builder; public API and webhooks; staff accounts.

Version 2 (sections 16 to 26): flash sale, product add-ons, formatted product descriptions, reviews, Meta Pixel and GA4, importing products through lynk.id's Open API, choice questions, units sold, and a product video.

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

`/admin/pesanan`: tabs Semua, Menunggu, Perlu Konfirmasi, Lunas, Batal/Kedaluwarsa; search by number or email; filter by date and product; detail with timeline, note, confirm or reject, cancel an unpaid order, send the email of a pending or paid order again; CSV export.

- `/pesanan/:number?s=<secret>`: status and payment instructions. It never shows files or links. A wrong secret answers 404.
- Emails through the starter's outbox: order created (with instructions, unless free), paid (link to Area Pembeli), and to the creator a new-paid-order and a transfer-reported notice (address: section 27).

## 11. Area Pembeli

`/member`: enter email, receive a 6-digit code, then "Pembelian Saya": paid orders' products with their files and links, and unpaid orders with their order page.

- The answer to a code request never depends on the email asked for (`BUYER_MESSAGES`): a code is being sent if the email has an order, or the shop cannot send email now (section 27). A code is sent only to an email that has an order.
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

---

# Version 2: complete the digital product

Approved by the user on 2026-12-26. Sections 1 to 15 stay as approved; a rule below that changes one of them says so. The decisions are in section 23.

## 16. Scope and access of version 2

Six features: flash sale (17), product add-ons (18), reviews (19), Meta Pixel and GA4 (20), product import from lynk.id (21), formatted product descriptions (25). Three small additions of the same day: choice questions, units sold, and a product video (26).

Not in version 2: a cart, product variants, a flash sale across several products at once, review photos, a "please review" email, Google Tag Manager, TikTok, events sent to Meta or Google by the server, import of anything but digital products.

| Role | Sees | Changes |
|---|---|---|
| Creator | Everything below under `/admin` | Flash sales, add-ons, descriptions, import; hides and answers reviews, never edits or writes one; tracking ids |
| Buyer (email session) | Files of the add-ons they paid for; their own reviews | Their own review of a product they paid for |
| Visitor | A running flash sale, add-ons, shown reviews | Picks add-ons at checkout; allows or refuses tracking |

- Access is decided in the Durable Object. Someone else's add-on file, review, or product answers 404.
- New admin APIs are under `/api/admin/kios/`, so visitors and buyer sessions are refused as today.

### Data model

All in the `kios` plugin; money and times as in section 3.

- `kios_flash_sales`: product, price, starts_at, ends_at, quota (null = no quota), sold. A product has at most one sale that has not ended.
- `kios_order_items.sale_id`: the flash sale the unit price came from, or null.
- `kios_products.addon_required`; `kios_product_addons`: product, position, name, description, price, removed_at. `kios_addon_files`: add-on, position, kind, name, R2 key or URL, size. Files have their own table, so today's queries for product files never return an add-on's file.
- `kios_order_addons`: (order, add-on) primary key, name and price as they were.
- `kios_reviews`: product, email, order, rating, body, name (empty = hidden name), reply, replied_at, hidden, created_at, updated_at; (product, email) unique. `kios_products.show_reviews`, `review_count`, `review_sum` (shown reviews only). `kios_review_holds`: (product, email) of a buyer who deleted a hidden review.
- `kios_products.source_ref` (`lynk:<block_id>`, unique among products not deleted) and `import_notes` (JSON, the to-do list of an imported product).
- `kios_products.description_html` (sanitised, null until the product is saved once in version 2); `description` keeps the plain text of before.
- `kios_products.questions`: a question may hold `choices` (a list of texts); without it the answer is free text, as in version 1.
- `kios_products.show_sold`, `sold_count` (units in paid orders, counted on every product), `video_url` ('' = none).
- Tracking adds no table: three settings, and the choice stays in the visitor's browser.
- `subtotal` of an order becomes unit price × quantity + add-ons. The table's rule `total = subtotal - discount + unique code` stays.

## 17. Flash sale

A lower price for a limited time, on one product. In the product form, right after the price: **Flash sale** with price, start, end, and an optional quota.

- Only for a fixed price above Rp1.000. The sale price is at least Rp1.000 and below the selling price. Start and end are required, in the store's time zone.
- While it runs, the product page, the cards on the storefront, and the checkout show the sale price, the selling price struck through (in place of the compare price), and a "Flash Sale" label. The product page and the checkout also show "Berakhir dalam 02:14:09" and, with a quota, "Sisa x dengan harga flash sale".
- A scheduled sale is visible to the creator only.
- The quota counts units ordered at the sale price. It is taken in the order write, together with stock, and given back when an order expires or is cancelled. When it is used up, the selling price is back. An order larger than what is left is refused; it is never split over two prices.
- The server decides the price at the moment the order is written. The order keeps that price until it expires, also when the sale ends first. A late payment of an expired order counts again, even beyond the quota.
- The checkout sends the total the buyer saw. When the server's total differs (the sale ended, its quota ran out, the creator changed a price), no order is made and the page shows the new total. This holds for every order, not only in a flash sale. The unique code is not part of the comparison.
- A voucher cannot be used on a product while its flash sale runs, and shown vouchers are hidden then.
- The sale can be changed while it runs (units sold so far stay counted) and ended early with **Hentikan flash sale**. After it ended, the form starts a new one. The order detail marks an order made at a sale price.
- Duplicating a product does not copy its flash sale.
- Caching: a cached page may never outlive a price change. When a sale starts or ends within the page's cache time (60 seconds, plus 300 seconds of serving it stale), `max-age` ends at that moment and `stale-while-revalidate` is left out. The countdown uses the visitor's clock. At zero the product page reloads; the checkout puts the selling price back in place, so nothing typed is lost. A wrong clock never changes the price of an order.

Errors in the form: "Flash sale hanya untuk produk dengan harga tetap di atas Rp1.000.", "Harga flash sale minimal Rp1.000.", "Harga flash sale harus lebih rendah dari harga jual.", "Waktu mulai dan berakhir wajib diisi.", "Waktu berakhir harus setelah waktu mulai.", "Waktu berakhir sudah lewat.", "Kuota flash sale harus angka 1 sampai 1.000.000, atau kosong."

Errors at checkout: "Harga berubah. Periksa lagi sebelum memesan.", "Kuota flash sale tinggal x.", "Voucher tidak berlaku saat flash sale."

## 18. Add-ons

Optional extras sold with a product (a template next to an e-book, a consultation next to a class). In the product form, after files and links: **Add-on**, up to 10, in the creator's order.

- Fields: name (≤ 100), description (≤ 300, optional), price (0, or ≥ Rp1.000), and up to 5 files or links (optional; same limits as product files).
- **Wajib pilih minimal satu** makes the buyer choose at least one.
- The checkout lists add-ons as checkboxes with name, description, and price. None is ticked beforehand. Each is taken once per order, whatever the quantity of the product.
- The server adds the prices it has; a price sent by the browser is ignored. An add-on that was removed or belongs to another product is refused.
- Add-ons work with a pay-what-you-want or free product. The product's minimum applies to the product's own amount. A free product with a paid add-on needs a payment method, like any paid order.
- A voucher counts over the subtotal with add-ons: its percentage, its minimum purchase, and its limit. A flash sale lowers the product's price only.
- After payment, Area Pembeli shows each add-on bought, under its product, with its files and links. An add-on without files is something the creator delivers by hand; the buyer sees its name and description.
- An add-on's file or link is given only to a session whose email has a paid order with that add-on. Having bought the product alone is not enough.
- The order page, the emails, the order detail, and the CSV name the add-ons and prices. The order page and the emails never show their files or links.
- Removing an add-on stops its sale; buyers who paid keep it. Changing its price or name does not change past orders. Duplicating a product copies its add-ons and files.

Errors in the form: "Maksimal 10 add-on.", "Nama add-on wajib diisi.", "Nama add-on maksimal 100 karakter.", "Deskripsi add-on maksimal 300 karakter.", "Harga add-on minimal Rp1.000 atau 0 untuk gratis.", "Maksimal 5 file dan link per add-on.", "Tambahkan add-on dulu, atau matikan wajib pilih."

Errors at checkout: "Pilih minimal satu add-on.", "Add-on tidak tersedia. Muat ulang halaman."

## 19. Reviews (Ulasan)

Only from people who bought the product.

- In Area Pembeli, each product of a paid order has **Beri Ulasan** (or **Ubah Ulasan**): 1 to 5 stars, text (≤ 1.000, optional), and a display name (≤ 40, filled in from the order) or **Sembunyikan nama**, which shows "Pembeli".
- One review per email and product, however many orders. The buyer can change or delete it. A free order counts as a purchase.
- A review shows at once. The creator can hide it and show it again, and give one public reply (≤ 500), which can be changed or removed. The creator cannot edit, delete, or write a review.
- Hiding cannot be got around: a changed review stays hidden, and when a buyer deletes a hidden review, the text is really gone but their next review of that product starts hidden, until the creator shows it. The buyer is not told. (Decided 2026-12-26.)
- The product page shows the average with one decimal, the number of reviews, and the 10 newest with their replies. "Lihat semua ulasan" opens `/p/:code/ulasan`, 20 per page (not indexed by search engines). Product cards show the stars and the number once there is one.
- The average and the number count shown reviews only.
- The product form has **Tampilkan ulasan** (on by default). Off hides reviews, the average, and the button in Area Pembeli; nothing is deleted. A duplicated product starts without reviews.
- `/admin/ulasan` (sidebar group Penjualan, after Voucher): newest first, filter by product, stars, and hidden; actions Sembunyikan, Tampilkan, Balas. The creator sees the buyer's email there.
- Text is plain text: HTML shows as typed and links are not clickable. The buyer's email and order number never appear on a public page or in a public API.
- Saving is rate limited per client, like orders.

Errors: "Pilih 1 sampai 5 bintang.", "Ulasan maksimal 1.000 karakter.", "Nama tampilan maksimal 40 karakter.", "Balasan maksimal 500 karakter.", "Terlalu banyak percobaan. Coba lagi nanti." A product the session did not buy answers 404.

## 20. Meta Pixel and GA4 (Pelacakan)

The creator fills in two ids on Pengaturan, section **Pelacakan iklan**: Meta Pixel ID (6 to 20 digits) and Google Analytics ID (`G-…`). Ids only, never a script. Empty means nothing is loaded and nothing is asked. Errors: "Meta Pixel ID hanya angka, 6 sampai 20 digit.", "Gunakan ID berformat G-XXXXXXXXXX."

**Consent.** The creator chooses under **Kapan pelacakan dimulai** in the same section:

- **Tanya pengunjung dulu** (default): nothing is requested from Meta or Google, and no cookie of theirs is set, before the visitor agrees.
- **Langsung**: the tags load on the first page, without a bar. Help text: "Langsung berarti Meta dan Google menerima data kunjungan sebelum pengunjung diminta izin; menjelaskannya kepada pengunjung menjadi tanggung jawab Anda."

A refusal stored in the browser is respected in both modes, also after the creator switches. An earlier agreement stays valid. Everything below (what is sent, where tags may run, security headers, caching) is the same in both modes.

- In "Tanya pengunjung dulu", a bar at the bottom, naming only the services in use: "Toko ini ingin memakai Meta Pixel dan Google Analytics untuk mengukur iklan dan kunjungan." with two equal buttons, **Izinkan** and **Tolak**. The shop works the same either way.
- The choice stays in that browser for 180 days (`localStorage`), never on the server. "Pengaturan privasi" in the footer, shown in both modes, changes it; withdrawing also removes the `_fbp`, `_fbc`, and `_ga` cookies.

**What is sent.**

| Moment | Meta | GA4 |
|---|---|---|
| Any page with tags | `PageView` | `page_view` |
| Product page | `ViewContent` | `view_item` |
| Checkout opened | `InitiateCheckout` | `begin_checkout` |
| Order paid | `Purchase` | `purchase` |

- With it: product code and title, quantity, amount, currency `IDR`, and an event id. Never the email, name, phone, answers, voucher, order number, or order secret.
- Meta's automatic button and page data are off (`autoConfig` false); Google signals and ad personalisation are off. Meta's "automatic advanced matching", which can read form fields, is switched in Meta's own Events Manager: the setting's help text tells the creator to leave it off.

**Where tags may run.** The storefront, product, review, and checkout pages, and `/terima-kasih`. Never on `/pesanan/:number`, Area Pembeli, sign-in, or `/admin`, and never in the editor's preview.

- The order page's address holds the order's secret (`?s=`), and both tags send the page's address. So `Purchase` is never sent from there. When the order page sees a paid order, tracking is allowed in this browser (agreed, or "Langsung" without a refusal), and it has not counted the order yet, it opens `/terima-kasih` once: "Terima kasih, pembayaran diterima.", the product's success message, **Buka Area Pembeli**, and **Kembali ke pesanan**. The amount and product reach that page through `sessionStorage`, not its address. Opened without them, it shows the thanks and counts nothing.
- The event id is a hash made from the order's secret, so the same purchase counted on two devices carries one id. It cannot be turned back into the order.
- A transfer confirmed later counts only when the buyer opens the order page again in a browser where tracking is allowed. Numbers at Meta and Google are therefore lower than Statistik, which stays the true count.

**Security headers.** Storefront pages send no Content-Security-Policy today. Version 2 adds one to every page of the plugin:

- Scripts only from the site itself, plus the plugin's inline scripts by hash. No nonce: pages are cached for everyone, so a nonce would be shared.
- Page data moves out of inline scripts into attributes or JSON, so each script's text, and its hash, stays the same.
- Images from any `https:` address, because text blocks may hold them; inline styles allowed (theme and text blocks); frames only from YouTube and TikTok; the site framed only by itself (the editor's preview).
- `https://connect.facebook.net` and `https://www.facebook.com` are allowed only when the Pixel id is set, and Google's hosts (`https://www.googletagmanager.com`, `https://*.google-analytics.com`, `https://*.google.com`) only when the GA4 id is set, and both only on pages that may run tags. The order page and Area Pembeli allow scripts, images, and connections of the site itself only, so there the browser blocks any tag.
- The order page and Area Pembeli send `Referrer-Policy: strict-origin`. Without it, following a link from the order page to the storefront would hand the address with the secret to the tags there.

**Caching.** The HTML is the same for every visitor; the choice is read in the browser. The mode is the store's, so it is in the HTML like the ids. The public cache stays as it is. A changed id reaches pages within about a minute.

## 21. Product import from lynk.id

For a seller moving over: **Impor produk** on Halaman Saya opens `/admin/halaman/impor`. It uses lynk.id's official Open API with the seller's own key (checked against its documentation on 2026-12-26, and tried with a real key of a free account the same day). It copies products; it changes nothing at lynk.id. The page names lynk.id in plain text as the source and says "Kioslink tidak berafiliasi dengan lynk.id."

1. **Key.** The seller creates it at lynk.id (Settings > Integrations > API Keys) and pastes it. The page keeps it in memory only and sends it with each step. It is never stored, logged, or sent back, and goes to `api.lynk.id` only. At the end the page advises revoking it.
2. **Choose.** The page lists the products found, and a target page is chosen (default Beranda). Products already imported are marked "Sudah diimpor" and cannot be picked again until the copy is deleted. What cannot be imported is listed with its reason.
3. **Import**, one product at a time, with progress. A product that fails does not stop the others. Closing the page keeps what was imported; opening it again continues from there.
4. **Finish by hand.** An imported product arrives with its block hidden and the label "Perlu dilengkapi". Its form shows what is missing until it is saved. This is the only product that may exist without a file or link (section 7); saving its form asks for one as usual.

Only `digital` products are imported. Courses, videos, content, chat, events, physical products, appointments, and support are listed as "Jenis ini belum didukung.", and a product with variants as "Produk dengan varian belum didukung." The API leaves out products that are hidden or unpublished at lynk.id, so they never appear; the page says so.

| At lynk.id | In Kioslink | When it does not fit |
|---|---|---|
| Name | Title | Cut at 100 characters, noted |
| Description (HTML) | Formatted description, through the sanitiser of section 25; images with an `http(s)` address stay where they are, noted | What the sanitiser drops is gone; longer than 100.000 characters: plain text only, noted |
| Price, price before discount | Price, compare price | Below Rp1.000 (not 0) or above Rp100.000.000: not imported, with the reason |
| Pay as you wish: minimum, suggested | Pay what you want | A suggested price below the minimum becomes the minimum |
| Image | Image, copied to R2 | Not JPG, PNG, WebP, or GIF, over 2 MB, or unreachable: no image, noted |
| Add-ons, "must choose one" | Add-ons without files, required | More than 10, or a price of Rp1 to Rp999: left out, noted |
| Questions | Questions, with their choices | More than 5 left out, noted; more than 30 choices or longer than 100 characters: cut, noted; an answer of the buyer's own (`is_other`): only the list is kept, noted |
| Name and phone required | Built-in questions | Not required: name may stay empty, phone is not asked. The API does not tell an optional phone field from none; the page says so |
| Unlimited stock, limit per checkout | No stock limit, maximum per order | Limited stock: the API says only whether some is left, never how many. Stock is set to 0, noted |

**What the seller must finish by hand**, shown on the page before and after the import:

- The files or links of every product and add-on. The API does not give them. A product without a file or link cannot be shown: "Tambahkan minimal satu file atau link sebelum menampilkan produk ini."
- The number in stock, when it is limited.
- The price, if a sale was running: the API gives the price of that moment and not when the sale ends.
- Images inside descriptions: they still load from lynk.id's server, so upload them here before closing that account.
- Product images that did not fit, success message, button label, show window, layout.
- Vouchers, reviews, and statistics; hidden products; courses, events, and other types; link, text, image, and video blocks.
- **Buyers and past orders.** The API has no list of them. Old buyers do not get an Area Pembeli here: they keep their access at lynk.id, so the seller should keep that account until every buyer has their files.

Errors: "API key harus diawali lynk_sk_.", "API key tidak valid.", "API key sudah kedaluwarsa. Buat yang baru di lynk.id.", "Akses API akun lynk.id ini belum aktif.", "Produk ini tidak ditemukan lagi di lynk.id.", "Terlalu banyak permintaan ke lynk.id. Dilanjutkan dalam x detik.", "lynk.id sedang tidak bisa dihubungi. Coba lagi nanti.", "Halaman tujuan tidak ditemukan."

- The list is read to its last page (`next_cursor` is null); a short page is not the end. lynk.id allows 60 requests a minute per key; at that limit the page waits as long as the answer says and goes on.
- The image is fetched over `https` only, with at most 3 redirects, 10 seconds, and 2 MB, and without the key.
- Found with a real key: [`research/lynk-id.md`](research/lynk-id.md).

## 22. Cost on the Free Plan

Estimates, counting one row for the table and one per index. Limits per day: 5 million rows read, 100.000 rows written, 100.000 Worker requests.

| Feature | Extra rows written | Extra rows read |
|---|---|---|
| Flash sale | 1 per order at a sale price, 1 when it is released; about 3 to save a sale | 1 to 2 per product when a page is rebuilt after its cache was cleared |
| Add-ons | 1 per add-on in an order | up to 10 per product page rebuild; the files only in Area Pembeli |
| Reviews | about 4 per review saved, 3 per hide or show | up to 11 per product page rebuild (count and average are stored on the product, never summed); 21 per page of all reviews |
| Meta Pixel and GA4 | 0 | 0; one more Worker request per counted purchase |
| Descriptions | 0 | 0: the same row, a longer text |
| Choice questions, product video | 0 | 0: the same row |
| Units sold | 1 per item when an order is paid | 0: the number is on the product's row, never summed for a visit |
| Import | up to about 30 per product, once | a few per product; 1 Worker request and 2 to 5 outgoing requests each |

- 1.000 orders a day at a sale price with two add-ons each write about 3.000 rows more: 3% of the limit. 100 imported products write about 3.000 rows, once, in about two minutes.
- Visits write nothing new. The largest cost stays version 1's own: one row per view and per click (section 13), so about 100.000 views and clicks a day is where the Free Plan ends, with or without version 2.
- Public pages keep today's caches (Durable Object memory, 30 seconds in the Worker, 60 seconds in the browser). An order or a review clears the first one; at 500 orders a day and a page of 30 products that is roughly 75.000 rows read, under 2% of the limit.
- Files of add-ons and imported images count toward R2's free storage like today's files.

## 23. Decisions of version 2 (user, 2026-12-26)

Numbered on from section 14. Decision 11 (these features come after version 1) is carried out here.

14. **No voucher on a product during its flash sale.**
15. **A flash sale may have its own quota**, optional.
16. **An add-on is taken once per order**, whatever the quantity.
17. **An add-on may have its own files**, given only to those who bought it.
18. **Reviews show at once**; the creator can hide them.
19. **No testimonials typed by the creator.** "Ulasan" always means a real buyer.
20. **The creator chooses whether visitors are asked before tracking.** The user asked for the choice; "Tanya pengunjung dulu" as the default, the help text, and respecting an earlier refusal in both modes are proposed by the orchestrator and can still be changed.
21. **Tags may run on the checkout page**, with automatic data off.
22. **No purchases sent from the server** (Conversions API) for now.
23. **One Meta Pixel and one GA4 id for the store.**
24. **Only `digital` products without variants are imported.**
25. **The import page may say "lynk.id"** in plain text, with "Kioslink tidak berafiliasi dengan lynk.id."
26. **Product descriptions are formatted**, with images, from version 2 and before the import (section 25).
27. **No prototypes for version 2.**
28. **Order: flash sale, add-ons, descriptions, import, reviews, tracking; one release at the end.**
29. **The text block keeps typed line breaks**, like descriptions (decided by the user on 2026-12-26; changed from version 1, where a line break needed `<br>` or a paragraph). Existing blocks change only when their text is edited.
30. **Choice questions, units sold, and a product video are part of 0.2.0** (user, 2026-12-26). Taken as the simplest option, not decided by the user: one answer per question; at most 30 choices; a duplicate starts at 0 sold; TikTok videos too, since the video block already has them.

## 24. Acceptance of version 2

As in section 15: a Vitest test through `call()` or `Db` RPC, unless marked as a browser check. lynk.id is played by a `fetch` mock, as Duitku is.

| Id | Check |
|---|---|
| TC-26 | Each flash sale form rule refuses with its message; also a selling price lowered to or below a scheduled or running sale price. |
| TC-27 | Before, during, and after a sale, the card, the product page, the checkout, and a new order all have the right price; a scheduled sale appears on no public page. |
| TC-28 | An order whose total differs from what the buyer saw answers 409 and writes nothing. An order made during the sale keeps its price after it ends. |
| TC-29 | Two orders for the last unit of a quota: one succeeds. Expiry and cancelling give it back; an order above what is left is refused; a used-up quota brings the selling price back. |
| TC-30 | A voucher is refused, and not shown, while the sale runs, and works again after it. |
| TC-31 | A page's cache time never passes the start or the end of a sale. |
| TC-32 | Each add-on form rule refuses with its message. |
| TC-33 | The server adds up the add-ons itself; a removed one or one of another product is refused; "wajib pilih" refuses an order without one. |
| TC-34 | An add-on's files and links reach only a buyer who paid for that add-on; a buyer of the product alone gets 404. Removing the add-on keeps that access. |
| TC-35 | A free product with a paid add-on needs a payment method; a voucher's minimum and percentage count the add-ons. |
| TC-36 | The order page, emails, order detail, and CSV name the add-ons, without files or links; a duplicated product has its own copies. |
| TC-37 | Only a session with a paid order of the product can review it, others get 404; a second review replaces the first. |
| TC-38 | Each review rule refuses with its message; HTML in a review or reply shows as text. |
| TC-39 | The average and number stay right after adding, changing, hiding, showing, and deleting a review. |
| TC-40 | No public page or API holds a reviewer's email or order number; a hidden name shows "Pembeli". |
| TC-41 | Only the creator hides and replies; no route lets the creator change a review's stars or text. |
| TC-42 | The product page shows the 10 newest reviews, the rest come in pages of 20, and "Tampilkan ulasan" off removes them all. |
| TC-43 | Without ids, a page has no consent bar and its policy names no other host; a malformed id is refused with its message. |
| TC-44 | With an id, in both modes, the HTML is the same with and without cookies and still publicly cached, and the policy names only that service's hosts. |
| TC-45 | The order page, Area Pembeli, and `/admin` never hold tags; the first two never allow their hosts, also with both ids set, and send `Referrer-Policy: strict-origin`. |
| TC-46 | (browser) In "Tanya pengunjung dulu", before consent and after a refusal, no request goes to Meta or Google. After consent each event is sent as in section 20 and `Purchase` once, and no request holds the email, name, phone, order number, or secret. |
| TC-47 | (browser) Under the new policy, search, the beacon, videos, checkout, Duitku, Area Pembeli, and the editor's preview still work, with no policy error in the console. |
| TC-48 | The import list follows every page, also a short one; it separates what cannot be imported, with the reason, and marks what was imported before. |
| TC-49 | A product is imported as in the table of section 21, with a note for each thing dropped. |
| TC-50 | An imported product is hidden and answers 404; it cannot be shown without a file or link, and sells after one is added. |
| TC-51 | Each lynk.id error gives its message; one failing product leaves the others; importing the same product twice makes one. |
| TC-52 | The key is in no table, answer, or log line, and is not sent to the image's host; visitors and buyer sessions cannot import. |
| TC-53 | An image that is too large, not an image, or redirected to `http` leaves the product without an image, with a note. |
| TC-54 | (browser) The user imports from their own lynk.id account with their own key. |
| TC-55 | A database made by v0.1.0, with products, orders, and vouchers, upgrades and keeps its prices, orders, and downloads. |
| TC-56 | (browser) A buyer pays for a flash sale product with an add-on, downloads both, and reviews it; the creator replies; at desktop width and 360 px. |
| TC-57 | A description keeps its formatting and images and loses scripts, handlers, iframes, forms, and `javascript:` URLs; one that is too long is refused with its message. |
| TC-58 | A description from before version 2 shows the same: line breaks stay, and `<`, `&`, and typed tags show as typed, on the page and after opening and saving the form. Text typed without a tag behaves the same. |
| TC-59 | The page's meta description is plain text; an image uploaded for a description is removed from storage only when no description uses it. |
| TC-60 | (browser) A creator formats a description and adds an image; the product page shows both, at desktop width and 360 px. |
| TC-61 | The mode is "Tanya pengunjung dulu" until changed; an unknown mode is refused; the page says which mode applies. |
| TC-62 | (browser) In "Langsung", tags load without a bar, "Pengaturan privasi" is there, and after a refusal nothing is requested on the next page. |
| TC-63 | (browser) After switching the mode either way, an earlier refusal and an earlier agreement still hold; a visitor who never chose gets the bar only in "Tanya pengunjung dulu". |
| TC-64 | After a buyer deletes a hidden review, its text and reply are in no table, and their next review of that product starts hidden, out of the average and number, until the creator shows it; other products and buyers are not affected. |
| TC-65 | A text block shows typed line breaks, `<`, and `&` as typed, and saving again adds nothing. A text block of version 1 stays the same through every change but one of its text, also one without a tag that holds entities; an edit of it shows no `&amp;`. |
| TC-66 | A choice question refuses an answer that is not in its list, also when the list changed meanwhile; "required" still applies; the order keeps the answer it was given. Questions and orders of before stay as they are. |
| TC-67 | The import keeps a question's choices without a note; a note says when choices were cut or when lynk.id also took an answer of the buyer's own. |
| TC-68 | "x terjual" shows on the product page and card only when switched on and above 0. It counts the units of paid orders, free ones included, also those paid before it was switched on or before version 2; an unpaid, cancelled, or expired order, a repeated callback, and a repeated confirmation add nothing. A duplicate starts at 0. |
| TC-69 | A product's video shows on its page as an embed the page's policy allows, together with the image; the card keeps the image. An address that is not a YouTube or TikTok video is refused with the video block's message. |
| TC-70 | (browser) The three on the product form, the product page, and the checkout at 360 px, the form also at desktop width; the video loads in the built app. |

Plus: `bun run check` and `bun run test` pass.

## 25. Formatted product descriptions and text blocks

Section 3 already said sanitised HTML; version 1 stored and showed plain text. From version 2 a description has formatting and images.

- The product form uses the text block's editor and the same sanitiser (section 5). Both forms get buttons that put tags around the selected text (Tebal, Miring, Judul, Daftar, Link) and **Sisipkan gambar**, which uploads an image (same types and size as other images).
- A description typed without a single tag is plain text: line breaks stay, `<` and `&` show as typed. It is saved as a paragraph, so the form shows HTML the next time.
- Line breaks typed between words stay when the description also has formatting.
- **The text block takes typed text the same way.** A block saved before keeps its stored HTML, and looks the same, until the creator changes its text: showing, hiding, moving, duplicating, reordering, or saving another colour or show window leaves the text as it is. Stored text without a tag is still HTML, not typed text: the form opens it in a paragraph, so `&amp;` in it never becomes visible.
- A description from before version 2 is never read as HTML. It shows as it did, and the form opens it converted (a paragraph with line breaks as `<br>`, special characters escaped), so saving changes nothing a visitor sees.
- Checkout, cards, emails, and the CSV do not show the description, as today. The page's meta description is its text without tags.
- An uploaded image is removed from storage when no description or text block uses it any more.
- At most 100.000 characters of HTML. Error: "Deskripsi maksimal 100.000 karakter."

## 26. Choice questions, units sold, and a product video

**Choice questions.** Each question for the buyer (section 7) is "Isian bebas" or "Pilihan". For "Pilihan" the creator types the choices, one per line; empty and repeated lines are dropped.

- 1 to 30 choices of at most 100 characters. Errors: "Isi pilihan jawaban, satu per baris.", "Maksimal 30 pilihan jawaban, masing-masing 100 karakter."
- The checkout shows a list, and the buyer picks one. The server takes only an answer from the list as it is at that moment. Error: "Jawaban untuk "<question>" tidak ada dalam pilihan. Muat ulang halaman, lalu pilih lagi." A required question without an answer keeps "<question> wajib diisi."
- An order keeps the answer as text, shown where answers show today (the order's details).

**Units sold.** "Tampilkan jumlah terjual" per product, off by default, shows "x terjual" on the product page and on the card, except in the layout "Ringkas" (a button). Nothing shows at 0.

- Counted: the quantity of the product in paid orders, free ones included. Add-ons are not counted. An order becomes paid once, and paid is final, so nothing is counted twice or taken back.
- The number is kept on the product for every product, so switching it on shows past orders too. The upgrade counts the paid orders already there.
- A duplicated product starts at 0 and keeps the switch.

**Product video.** An optional YouTube or TikTok link per product, with the rules, embed, and message of the video block (section 5). It plays on the product page, below the image when there is one. Cards and the checkout keep the image.

## 27. Failing email and the shop's notices (0.2.1)

- Nothing new is stored: the starter's outbox (`mail_outbox`) already keeps the status, tries, and last error of every mail for 30 days, background failures included, and stays out of backups. No migration.
- Beranda warns while mail fails: since when, how many mails (counted up to 100), a plain reason, and what to do. "Fails" means a mail failed after the last one that went out and after the mail settings were last saved. The server's raw answer is not shown; the test email shows it.
- Saving the mail settings tries all waiting mail again at once, so the warning goes away by itself. Codes that have expired are dropped.
- Mail that was given up on (about 9 hours of retries) is not sent again by itself: once mail works, Beranda names those paid orders until each is sent again.
- An order shows the state of the buyer's newest email. "Kirim ulang email" works for a pending order (how to pay) and a paid one (access). It replaces a mail about the same thing that still waits. A mail never changes an order's status.
- Buyers: while order mail fails, everyone who asks for a code is told so. A sign-in code's own outcome and an address the server refused do not count for this message, because they would tell a stranger who has an order.
- `kios.noticeEmail` (Pengaturan > Toko, "Email pemberitahuan toko") receives the shop's notices in place of the admins' profile addresses. Empty: the admins, as before. Empty and no admin address: Beranda says nobody gets them.

| ID | Check |
|---|---|
| TC-71 | Wrong SMTP details, failing in the background: Beranda and the order say so in plain words, without the raw answer or an address; the order's status stays. |
| TC-72 | The warning goes away after a mail goes out; saving the mail settings tries again at once; given-up access emails are named until sent again. |
| TC-73 | The answer to a code request is the same for known and unknown addresses, also when only a code fails, and tells everyone when the shop's mail fails. |
| TC-74 | A failed code is tried again by the alarm; one refused address does not change the answer for others. |
| TC-75 | Notices go to the admins while the setting is empty, to the one address when filled in; Beranda says when nobody gets them; anything but one address is refused. |

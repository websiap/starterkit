// Append only: never edit, rename, or reorder a migration a database may have applied.
// Times are epoch milliseconds; booleans are 0 or 1.
export const migrations = [
  {
    name: 'kios_0001_pages',
    sql: `CREATE TABLE kios_profile (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    name TEXT NOT NULL DEFAULT '' CHECK(length(name) <= 80),
    about TEXT NOT NULL DEFAULT '' CHECK(length(about) <= 300),
    avatar_key TEXT,
    banner_key TEXT,
    social TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(social)),
    theme TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(theme)),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
  );
  INSERT INTO kios_profile (id) VALUES (1);
  CREATE TABLE kios_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 40),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 40),
    position INTEGER NOT NULL,
    visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0, 1)),
    home INTEGER NOT NULL DEFAULT 0 CHECK(home IN (0, 1)),
    created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    CHECK(home = 0 OR visible = 1)
  );
  CREATE UNIQUE INDEX kios_pages_one_home ON kios_pages(home) WHERE home = 1;
  INSERT INTO kios_pages (slug, title, position, visible, home) VALUES ('beranda', 'Beranda', 0, 1, 1);
  CREATE TABLE kios_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_id INTEGER NOT NULL REFERENCES kios_pages(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK(type IN ('image', 'text', 'link', 'video', 'social', 'product')),
    position INTEGER NOT NULL,
    visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0, 1)),
    highlight INTEGER NOT NULL DEFAULT 0 CHECK(highlight IN (0, 1)),
    wiggle INTEGER NOT NULL DEFAULT 0 CHECK(wiggle IN (0, 1)),
    show_from INTEGER,
    show_until INTEGER,
    data TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(data)),
    -- kios_products arrives in a later migration; the server keeps this pointing at a product.
    product_id INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    CHECK((type = 'product') = (product_id IS NOT NULL)),
    CHECK(show_from IS NULL OR show_until IS NULL OR show_from < show_until)
  );
  CREATE INDEX kios_blocks_page ON kios_blocks(page_id, position);`,
  },
  {
    name: 'kios_0002_products',
    sql: `CREATE TABLE kios_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE CHECK(length(code) = 12 AND code NOT GLOB '*[^a-z0-9]*'),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 50000),
    image_key TEXT,
    price_type TEXT NOT NULL CHECK(price_type IN ('fixed', 'pwyw')),
    price INTEGER NOT NULL DEFAULT 0 CHECK(price >= 0),
    compare_price INTEGER CHECK(compare_price IS NULL OR compare_price > price),
    min_price INTEGER NOT NULL DEFAULT 0 CHECK(min_price >= 0),
    suggested_price INTEGER NOT NULL DEFAULT 0 CHECK(suggested_price >= min_price),
    stock INTEGER CHECK(stock IS NULL OR stock >= 0),
    max_per_order INTEGER CHECK(max_per_order IS NULL OR max_per_order >= 1),
    button_label TEXT NOT NULL CHECK(length(button_label) BETWEEN 1 AND 30),
    layout TEXT NOT NULL CHECK(layout IN ('default', 'grid', 'besar', 'ringkas')),
    ask_name TEXT NOT NULL CHECK(ask_name IN ('required', 'on', 'off')),
    ask_phone TEXT NOT NULL CHECK(ask_phone IN ('required', 'on', 'off')),
    questions TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(questions)),
    success_message TEXT NOT NULL DEFAULT '' CHECK(length(success_message) <= 1000),
    -- A deleted product stays for its orders and buyers; it no longer shows or sells.
    deleted_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
  );
  CREATE TABLE kios_product_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES kios_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('upload', 'link')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    file_key TEXT,
    url TEXT,
    size INTEGER,
    CHECK((kind = 'upload') = (file_key IS NOT NULL AND size IS NOT NULL)),
    CHECK((kind = 'link') = (url IS NOT NULL))
  );
  CREATE INDEX kios_product_files_product ON kios_product_files(product_id, position);
  CREATE INDEX kios_blocks_product ON kios_blocks(product_id);`,
  },
  {
    name: 'kios_0003_orders',
    sql: `CREATE TABLE kios_bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position INTEGER NOT NULL,
    bank TEXT NOT NULL CHECK(length(bank) BETWEEN 1 AND 40),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    number TEXT NOT NULL CHECK(length(number) BETWEEN 1 AND 30)
  );
  CREATE TABLE kios_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE,
    secret TEXT NOT NULL CHECK(length(secret) = 24),
    email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
    name TEXT NOT NULL DEFAULT '' CHECK(length(name) <= 80),
    phone TEXT NOT NULL DEFAULT '' CHECK(length(phone) <= 20),
    -- [{ label, answer }], the product's questions as they were asked.
    answers TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(answers)),
    subtotal INTEGER NOT NULL CHECK(subtotal >= 0),
    discount INTEGER NOT NULL DEFAULT 0 CHECK(discount >= 0 AND discount <= subtotal),
    voucher_code TEXT NOT NULL DEFAULT '',
    unique_code INTEGER NOT NULL DEFAULT 0 CHECK(unique_code BETWEEN 0 AND 999),
    total INTEGER NOT NULL CHECK(total = subtotal - discount + unique_code),
    method TEXT NOT NULL CHECK(method IN ('online', 'transfer', 'free')),
    -- The bank account shown to the buyer (JSON { bank, name, number }), kept as it was.
    bank TEXT CHECK(bank IS NULL OR json_valid(bank)),
    status TEXT NOT NULL CHECK(status IN ('pending', 'reported', 'paid', 'cancelled', 'expired')),
    -- "Sudah Transfer": JSON { sender, bank, at }.
    report TEXT CHECK(report IS NULL OR json_valid(report)),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 2000),
    -- 1 while the order holds its quantity of the product's stock.
    stock_held INTEGER NOT NULL DEFAULT 0 CHECK(stock_held IN (0, 1)),
    -- Units a late payment could not take from stock (SPEC 9: stock below zero is noted on the order).
    stock_short INTEGER NOT NULL DEFAULT 0 CHECK(stock_short >= 0),
    expires_at INTEGER,
    paid_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK((method = 'free') = (total = 0)),
    CHECK((status = 'paid') = (paid_at IS NOT NULL))
  );
  CREATE INDEX kios_orders_created ON kios_orders(created_at);
  CREATE INDEX kios_orders_email ON kios_orders(email, created_at);
  CREATE INDEX kios_orders_status ON kios_orders(status, expires_at);
  -- Two unpaid transfer orders never share a total, so a transfer of that amount names one order (SPEC 9).
  CREATE UNIQUE INDEX kios_orders_open_total ON kios_orders(total)
    WHERE method = 'transfer' AND unique_code > 0 AND status IN ('pending', 'reported');
  CREATE TABLE kios_order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES kios_orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES kios_products(id),
    title TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price >= 0),
    quantity INTEGER NOT NULL CHECK(quantity >= 1)
  );
  CREATE INDEX kios_order_items_order ON kios_order_items(order_id);
  CREATE INDEX kios_order_items_product ON kios_order_items(product_id);
  CREATE TABLE kios_order_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES kios_orders(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL
  );
  CREATE INDEX kios_order_events_order ON kios_order_events(order_id, id);`,
  },
  {
    name: 'kios_0004_online',
    sql: `CREATE TABLE kios_online_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES kios_orders(id) ON DELETE CASCADE,
    merchant_order_id TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'failed', 'expired')),
    reference TEXT NOT NULL DEFAULT '',
    payment_url TEXT NOT NULL DEFAULT '',
    -- The site's address when the page was opened: links in the mail a later payment sends.
    origin TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    -- When the alarm asks Duitku next; null once settled.
    check_at INTEGER,
    checks INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    paid_at INTEGER
  );
  CREATE INDEX kios_online_payments_order ON kios_online_payments(order_id);
  CREATE INDEX kios_online_payments_check ON kios_online_payments(check_at);`,
  },
  {
    // Area Pembeli (SPEC 11): sign-in codes and buyer sessions, hashes only. Short-lived (`rowlessTables`).
    name: 'kios_0005_buyers',
    sql: `
  CREATE TABLE kios_buyer_codes (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE kios_buyer_sessions (
    hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX kios_buyer_sessions_email ON kios_buyer_sessions(email);`,
  },
  {
    // Vouchers (SPEC 12). Days are the store's (`YYYY-MM-DD`, both ends included). A voucher without products is for
    // every product. Its use is the orders holding it that are not cancelled or expired, so expiry releases it.
    name: 'kios_0006_vouchers',
    sql: `
  CREATE TABLE kios_vouchers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 3 AND 20),
    kind TEXT NOT NULL CHECK(kind IN ('percent', 'amount')),
    value INTEGER NOT NULL CHECK(value >= 1 AND (kind = 'amount' OR value <= 100)),
    max_amount INTEGER CHECK(max_amount IS NULL OR max_amount >= 1),
    min_total INTEGER NOT NULL DEFAULT 0 CHECK(min_total >= 0),
    quota INTEGER CHECK(quota IS NULL OR quota >= 1),
    start_day TEXT,
    end_day TEXT,
    shown INTEGER NOT NULL DEFAULT 1 CHECK(shown IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK(start_day IS NULL OR end_day IS NULL OR start_day <= end_day)
  );
  CREATE TABLE kios_voucher_products (
    voucher_id INTEGER NOT NULL REFERENCES kios_vouchers(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES kios_products(id),
    PRIMARY KEY (voucher_id, product_id)
  ) WITHOUT ROWID;
  ALTER TABLE kios_orders ADD COLUMN voucher_id INTEGER;
  CREATE INDEX kios_orders_voucher ON kios_orders(voucher_id, status);`,
  },
  {
    // Statistics (SPEC 13): one row per day (the store's, `YYYY-MM-DD`) and thing viewed or clicked; nothing about the
    // visitor. WITHOUT ROWID, so a hit writes exactly one row. A deleted block or product keeps its counts.
    name: 'kios_0007_stats',
    sql: `
  CREATE TABLE kios_stats_daily (
    day TEXT NOT NULL CHECK(length(day) = 10),
    kind TEXT NOT NULL CHECK(kind IN ('page', 'product', 'block')),
    target INTEGER NOT NULL,
    count INTEGER NOT NULL CHECK(count >= 1),
    PRIMARY KEY (day, kind, target)
  ) WITHOUT ROWID;
  CREATE INDEX kios_orders_paid ON kios_orders(paid_at);`,
  },
  {
    // Flash sales (SPEC 17). `sold` counts units of orders that hold them; a late payment may pass the quota, so no CHECK
    // compares the two. `sale_id` names the sale an item's price came from.
    name: 'kios_0008_flash_sales',
    sql: `
  CREATE TABLE kios_flash_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES kios_products(id),
    price INTEGER NOT NULL CHECK(price >= 1000),
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    quota INTEGER CHECK(quota IS NULL OR quota >= 1),
    sold INTEGER NOT NULL DEFAULT 0 CHECK(sold >= 0),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK(ends_at > starts_at)
  );
  CREATE INDEX kios_flash_sales_product ON kios_flash_sales(product_id, ends_at);
  ALTER TABLE kios_order_items ADD COLUMN sale_id INTEGER;`,
  },
  {
    // Add-ons (SPEC 18). Their files have a table of their own, so a query for a product's files never returns one. An
    // ordered add-on is never deleted (`removed_at`); the order keeps the name and price it had.
    name: 'kios_0009_addons',
    sql: `
  ALTER TABLE kios_products ADD COLUMN addon_required INTEGER NOT NULL DEFAULT 0 CHECK(addon_required IN (0, 1));
  CREATE TABLE kios_product_addons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES kios_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 300),
    price INTEGER NOT NULL CHECK(price = 0 OR price >= 1000),
    removed_at INTEGER
  );
  CREATE INDEX kios_product_addons_product ON kios_product_addons(product_id, position);
  CREATE TABLE kios_addon_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    addon_id INTEGER NOT NULL REFERENCES kios_product_addons(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('upload', 'link')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    file_key TEXT,
    url TEXT,
    size INTEGER,
    CHECK((kind = 'upload') = (file_key IS NOT NULL AND size IS NOT NULL)),
    CHECK((kind = 'link') = (url IS NOT NULL))
  );
  CREATE INDEX kios_addon_files_addon ON kios_addon_files(addon_id, position);
  CREATE TABLE kios_order_addons (
    order_id INTEGER NOT NULL REFERENCES kios_orders(id) ON DELETE CASCADE,
    addon_id INTEGER NOT NULL REFERENCES kios_product_addons(id),
    name TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price >= 0),
    PRIMARY KEY (order_id, addon_id)
  ) WITHOUT ROWID;
  CREATE INDEX kios_order_addons_addon ON kios_order_addons(addon_id);`,
  },
  {
    // Formatted descriptions (SPEC 25), sanitised. Null: not saved since version 1, whose plain text in `description` is
    // converted when read. It is not converted here: escaped text could pass that column's limit and stop the Worker.
    name: 'kios_0010_descriptions',
    sql: 'ALTER TABLE kios_products ADD COLUMN description_html TEXT CHECK(length(description_html) <= 100000);',
  },
  {
    // Products imported from elsewhere (SPEC 21): `source_ref` is `lynk:<block_id>`; `import_notes` is what is left to
    // do by hand, null once the form is saved.
    name: 'kios_0011_import',
    sql: `ALTER TABLE kios_products ADD COLUMN source_ref TEXT;
  ALTER TABLE kios_products ADD COLUMN import_notes TEXT;
  CREATE UNIQUE INDEX kios_products_source ON kios_products(source_ref) WHERE source_ref IS NOT NULL AND deleted_at IS NULL;`,
  },
  {
    // Reviews (SPEC 19): one per email and product. A product keeps the number and sum of its shown reviews.
    name: 'kios_0012_reviews',
    sql: `ALTER TABLE kios_products ADD COLUMN show_reviews INTEGER NOT NULL DEFAULT 1 CHECK(show_reviews IN (0, 1));
  ALTER TABLE kios_products ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE kios_products ADD COLUMN review_sum INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE kios_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES kios_products(id),
    order_id INTEGER NOT NULL REFERENCES kios_orders(id),
    email TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    body TEXT NOT NULL DEFAULT '' CHECK(length(body) <= 1000),
    name TEXT NOT NULL DEFAULT '' CHECK(length(name) <= 40),
    reply TEXT NOT NULL DEFAULT '' CHECK(length(reply) <= 500),
    replied_at INTEGER,
    hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(product_id, email)
  );
  CREATE INDEX kios_reviews_shown ON kios_reviews(product_id, id) WHERE hidden = 0;`,
  },
  {
    // Who deleted a review the creator had hidden: their next one on that product starts hidden (SPEC 19). Nothing of
    // the deleted review is kept.
    name: 'kios_0013_review_holds',
    sql: `CREATE TABLE kios_review_holds (
    product_id INTEGER NOT NULL REFERENCES kios_products(id),
    email TEXT NOT NULL,
    PRIMARY KEY (product_id, email)
  ) WITHOUT ROWID;`,
  },
  {
    // Units sold (SPEC 26): in paid orders, kept on every product so that no page sums orders. Counts those of before.
    name: 'kios_0014_sold',
    sql: `ALTER TABLE kios_products ADD COLUMN show_sold INTEGER NOT NULL DEFAULT 0 CHECK(show_sold IN (0, 1));
  ALTER TABLE kios_products ADD COLUMN sold_count INTEGER NOT NULL DEFAULT 0 CHECK(sold_count >= 0);
  UPDATE kios_products SET sold_count = s.units FROM (
    SELECT i.product_id, sum(i.quantity) AS units FROM kios_orders o JOIN kios_order_items i ON i.order_id = o.id WHERE o.status = 'paid' GROUP BY i.product_id
  ) s WHERE s.product_id = kios_products.id;`,
  },
  {
    // A product's video (SPEC 26): the address as typed, '' for none.
    name: 'kios_0015_product_video',
    sql: "ALTER TABLE kios_products ADD COLUMN video_url TEXT NOT NULL DEFAULT '' CHECK(length(video_url) <= 2000);",
  },
]

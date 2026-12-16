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
]

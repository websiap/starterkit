// Shopkit's migrations, in order. Append only: never edit, rename, or reorder one a database may have applied.
import type { Migration } from '@/server/migrations'

export const migrations: Migration[] = [
  {
    name: 'shopkit_0001_counters',
    sql: `CREATE TABLE shopkit_counters (
    key TEXT PRIMARY KEY,
    last INTEGER NOT NULL CHECK(last >= 0)
  ) WITHOUT ROWID;`,
  },
  {
    // Products as Berdu models them: variation groups with options (each option keeps a `ref`, unique in its group,
    // that rules point at), and ordered price, stock, and weight rules whose opt0..opt2 are a ref or NULL ("Apa
    // Saja"). price_min, price_max, and stock_total are kept in step by the server for the list. Times are ms.
    name: 'shopkit_0002_products',
    sql: `CREATE TABLE shopkit_categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    slug TEXT NOT NULL UNIQUE,
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE shopkit_products (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public', 'hidden', 'link')),
    category_id INTEGER REFERENCES shopkit_categories(id) ON DELETE SET NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    min_qty INTEGER NOT NULL DEFAULT 1,
    max_qty INTEGER,
    track_stock INTEGER NOT NULL DEFAULT 1,
    allow_backorder INTEGER NOT NULL DEFAULT 0,
    length INTEGER,
    width INTEGER,
    height INTEGER,
    vary_price INTEGER NOT NULL DEFAULT 0,
    vary_stock INTEGER NOT NULL DEFAULT 0,
    vary_weight INTEGER NOT NULL DEFAULT 0,
    wholesale INTEGER NOT NULL DEFAULT 0,
    seo_title TEXT NOT NULL DEFAULT '',
    seo_description TEXT NOT NULL DEFAULT '',
    seo_hidden INTEGER NOT NULL DEFAULT 0,
    price_min INTEGER,
    price_max INTEGER,
    stock_total INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_products_category ON shopkit_products(category_id);
  CREATE TABLE shopkit_product_images (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    key TEXT NOT NULL,
    PRIMARY KEY (product_id, position)
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_product_images_key ON shopkit_product_images(key);
  CREATE TABLE shopkit_variation_groups (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 2),
    name TEXT NOT NULL,
    PRIMARY KEY (product_id, position)
  ) WITHOUT ROWID;
  CREATE TABLE shopkit_variation_options (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    group_position INTEGER NOT NULL,
    ref INTEGER NOT NULL,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (product_id, group_position, ref)
  ) WITHOUT ROWID;
  CREATE TABLE shopkit_price_rules (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    opt0 INTEGER, opt1 INTEGER, opt2 INTEGER,
    min_qty INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL CHECK(price >= 0),
    compare_at INTEGER,
    cost INTEGER,
    PRIMARY KEY (product_id, position)
  ) WITHOUT ROWID;
  CREATE TABLE shopkit_stock_rules (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    opt0 INTEGER, opt1 INTEGER, opt2 INTEGER,
    sku TEXT NOT NULL DEFAULT '',
    stock INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX shopkit_stock_rules_product ON shopkit_stock_rules(product_id, position);
  CREATE TABLE shopkit_weight_rules (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    opt0 INTEGER, opt1 INTEGER, opt2 INTEGER,
    grams INTEGER NOT NULL CHECK(grams >= 0),
    PRIMARY KEY (product_id, position)
  ) WITHOUT ROWID;
  CREATE TABLE shopkit_stock_history (
    id INTEGER PRIMARY KEY,
    product_id INTEGER REFERENCES shopkit_products(id) ON DELETE SET NULL,
    stock_rule_id INTEGER,
    product_name TEXT NOT NULL,
    rule TEXT NOT NULL,
    change INTEGER NOT NULL,
    final INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref TEXT,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_stock_history_product ON shopkit_stock_history(product_id, id);`,
  },
  {
    // Katalog: hand-picked products (shopkit_catalog_products, in order) or conditions (JSON, see catalog.ts).
    name: 'shopkit_0003_catalogs',
    sql: `CREATE TABLE shopkit_catalogs (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    slug TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK(kind IN ('manual', 'auto')),
    match TEXT NOT NULL DEFAULT 'all' CHECK(match IN ('all', 'any')),
    conditions TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE shopkit_catalog_products (
    catalog_id INTEGER NOT NULL REFERENCES shopkit_catalogs(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (catalog_id, product_id)
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_catalog_products_product ON shopkit_catalog_products(product_id);`,
  },
  {
    // A local copy of the wilayah app's export (provinces, regencies, kecamatan, and postal codes per kecamatan),
    // replaced whole by a sync. Addresses on orders keep names, so a later data revision cannot break them.
    name: 'shopkit_0004_regions',
    sql: `CREATE TABLE shopkit_regions (
    code TEXT PRIMARY KEY,
    level INTEGER NOT NULL CHECK(level IN (1, 2, 3)),
    name TEXT NOT NULL,
    parent TEXT,
    label TEXT NOT NULL,
    search TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_regions_parent ON shopkit_regions(parent);
  CREATE TABLE shopkit_postal_codes (
    district TEXT NOT NULL,
    code TEXT NOT NULL,
    PRIMARY KEY (district, code)
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_postal_codes_code ON shopkit_postal_codes(code);
  CREATE TABLE shopkit_region_sync (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    version TEXT,
    data_source TEXT,
    attribution TEXT,
    etag TEXT,
    synced_at INTEGER,
    checked_at INTEGER,
    last_error TEXT
  );`,
  },
  {
    // Custom couriers (Berdu's "Kurir"): rates per region ('' = all of Indonesia, else a province, regency, or
    // kecamatan code); the most specific region holding the buyer's kecamatan wins (shipping.ts).
    name: 'shopkit_0005_couriers',
    sql: `CREATE TABLE shopkit_couriers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    mode TEXT NOT NULL CHECK(mode IN ('checkout', 'staff')),
    note TEXT NOT NULL DEFAULT '',
    image TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE shopkit_courier_rates (
    courier_id INTEGER NOT NULL REFERENCES shopkit_couriers(id) ON DELETE CASCADE,
    region TEXT NOT NULL,
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('flat', 'per_kg')),
    price INTEGER NOT NULL CHECK(price >= 0),
    estimate TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (courier_id, region)
  ) WITHOUT ROWID;`,
  },
  {
    // Bank accounts for Transfer Bank. Orders keep a copy of the account they were paid to.
    name: 'shopkit_0006_bank_accounts',
    sql: `CREATE TABLE shopkit_bank_accounts (
    id INTEGER PRIMARY KEY,
    position INTEGER NOT NULL,
    bank TEXT NOT NULL,
    name TEXT NOT NULL,
    number TEXT NOT NULL
  );`,
  },
]

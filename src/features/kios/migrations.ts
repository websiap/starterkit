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
]

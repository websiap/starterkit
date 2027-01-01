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
  {
    // Orders with snapshots of the buyer, address, items, and shipping; statuses use Berdu's codes (order.ts).
    // `total` and `shipping_cost` stay null while a "Dihitung oleh Staf" order waits for its rate.
    name: 'shopkit_0007_orders',
    sql: `CREATE TABLE shopkit_orders (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    secret TEXT NOT NULL,
    customer_id INTEGER,
    source TEXT NOT NULL DEFAULT 'store',
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    district TEXT NOT NULL,
    region_label TEXT NOT NULL,
    address TEXT NOT NULL,
    postal_code TEXT NOT NULL DEFAULT '',
    dropship_name TEXT,
    dropship_phone TEXT,
    note TEXT NOT NULL DEFAULT '',
    newsletter INTEGER NOT NULL DEFAULT 0,
    courier_id INTEGER,
    pickup INTEGER NOT NULL DEFAULT 0,
    shipping_name TEXT NOT NULL,
    shipping_estimate TEXT NOT NULL DEFAULT '',
    shipping_cost INTEGER,
    grams INTEGER NOT NULL,
    payment_method TEXT NOT NULL CHECK(payment_method IN ('transfer', 'cod')),
    unique_code INTEGER NOT NULL DEFAULT 0,
    subtotal INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    total INTEGER,
    payment_status TEXT NOT NULL,
    shipping_status TEXT NOT NULL,
    stock_status TEXT NOT NULL CHECK(stock_status IN ('reduced', 'not_reduced')),
    staff_note TEXT NOT NULL DEFAULT '',
    expires_at INTEGER,
    paid_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_orders_payment ON shopkit_orders(payment_status, unique_code);
  CREATE INDEX shopkit_orders_created ON shopkit_orders(created_at);
  CREATE TABLE shopkit_order_items (
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    product_id INTEGER REFERENCES shopkit_products(id) ON DELETE SET NULL,
    product_code TEXT NOT NULL,
    name TEXT NOT NULL,
    variant TEXT NOT NULL DEFAULT '',
    combo TEXT NOT NULL DEFAULT '[]',
    sku TEXT NOT NULL DEFAULT '',
    stock_rule_id INTEGER,
    image TEXT,
    price INTEGER NOT NULL,
    compare_at INTEGER,
    cost INTEGER,
    grams INTEGER NOT NULL,
    qty INTEGER NOT NULL CHECK(qty > 0),
    PRIMARY KEY (order_id, position)
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_order_items_product ON shopkit_order_items(product_id);
  CREATE TABLE shopkit_order_events (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_order_events_order ON shopkit_order_events(order_id, at);`,
  },
  {
    // Buyers' payment reports (Konfirmasi Pembayaran), with a copy of the account they paid to; staff accept or
    // reject them. Refund requests keep the buyer's reason on the order.
    name: 'shopkit_0008_order_payments',
    sql: `CREATE TABLE shopkit_order_payments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    transfer_date TEXT NOT NULL,
    account_id INTEGER,
    to_bank TEXT NOT NULL,
    to_name TEXT NOT NULL,
    to_number TEXT NOT NULL,
    from_bank TEXT NOT NULL,
    from_name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    proof TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'rejected')),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_order_payments_order ON shopkit_order_payments(order_id, created_at);
  CREATE INDEX shopkit_order_payments_proof ON shopkit_order_payments(proof);
  ALTER TABLE shopkit_orders ADD COLUMN refund_reason TEXT;`,
  },
  {
    // Kirim Barang: each shipment with its courier, resi, and how many of each order item (by position) it carried.
    // Batalkan Pengiriman deletes them; Riwayat keeps what happened.
    name: 'shopkit_0009_shipments',
    sql: `CREATE TABLE shopkit_shipments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    courier TEXT NOT NULL,
    resi TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_shipments_order ON shopkit_shipments(order_id, created_at);
  CREATE INDEX shopkit_shipments_resi ON shopkit_shipments(resi);
  CREATE TABLE shopkit_shipment_items (
    shipment_id INTEGER NOT NULL REFERENCES shopkit_shipments(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    qty INTEGER NOT NULL CHECK(qty > 0),
    PRIMARY KEY (shipment_id, position)
  );`,
  },
  {
    // Print marks (Berdu's "Tandai Sudah/Belum Print"): when staff last printed each document, or null.
    name: 'shopkit_0010_print_marks',
    sql: `ALTER TABLE shopkit_orders ADD COLUMN printed_invoice INTEGER;
  ALTER TABLE shopkit_orders ADD COLUMN printed_slip INTEGER;
  ALTER TABLE shopkit_orders ADD COLUMN printed_thermal INTEGER;`,
  },
  {
    // Pelanggan: customers (Tamu from guest checkouts, Manual from staff, Bisa Login once they have a password) and
    // their saved addresses; each order points at its customer (`shopkit_orders.customer_id`, there since 0002). Existing orders get Tamu customers by email, with
    // codes made from their ids (new codes are random and checked against these).
    name: 'shopkit_0011_customers',
    sql: `CREATE TABLE shopkit_customers (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    newsletter INTEGER NOT NULL DEFAULT 0,
    type TEXT NOT NULL CHECK(type IN ('login', 'guest', 'manual')),
    password_hash TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX shopkit_customers_email ON shopkit_customers(email) WHERE email <> '';
  CREATE TABLE shopkit_customer_addresses (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    district TEXT NOT NULL,
    address TEXT NOT NULL,
    postal_code TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX shopkit_customer_addresses_customer ON shopkit_customer_addresses(customer_id, position);
  CREATE INDEX shopkit_orders_customer ON shopkit_orders(customer_id, created_at);
  INSERT INTO shopkit_customers (code, first_name, email, phone, newsletter, type, created_at, updated_at)
    SELECT 'tmp-' || o.id, o.name, lower(o.email), o.phone, o.newsletter, 'guest', o.created_at, o.created_at FROM shopkit_orders o
    WHERE o.email <> '' AND o.id = (SELECT max(id) FROM shopkit_orders x WHERE lower(x.email) = lower(o.email));
  UPDATE shopkit_customers SET code = 'C-' || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', ((id / 1) % 62) + 1, 1) || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', ((id / 62) % 62) + 1, 1) || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', ((id / 3844) % 62) + 1, 1) || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', ((id / 238328) % 62) + 1, 1) || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', ((id / 14776336) % 62) + 1, 1) WHERE code LIKE 'tmp-%';
  UPDATE shopkit_orders SET customer_id = (SELECT c.id FROM shopkit_customers c WHERE c.email = lower(shopkit_orders.email)) WHERE email <> '';
  INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code)
    SELECT o.customer_id, 0, o.name, o.phone, o.district, o.address, o.postal_code FROM shopkit_orders o
    WHERE o.customer_id IS NOT NULL AND o.pickup = 0 AND o.id = (SELECT max(id) FROM shopkit_orders x WHERE x.customer_id = o.customer_id AND x.pickup = 0);`,
  },
  {
    // Customer sessions (cookie `<app>_customer`, SHA-256 of the token) and Lupa Password links. Short-lived: left
    // out of backups.
    name: 'shopkit_0012_customer_sessions',
    sql: `CREATE TABLE shopkit_customer_sessions (
    hash TEXT PRIMARY KEY,
    customer_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_customer_sessions_customer ON shopkit_customer_sessions(customer_id);
  CREATE TABLE shopkit_customer_resets (
    hash TEXT PRIMARY KEY,
    customer_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );`,
  },
  {
    // Riwayat of a customer (Login Sebagai Pelanggan, password set by staff), and which staff member opened a
    // customer session.
    name: 'shopkit_0013_customer_events',
    sql: `CREATE TABLE shopkit_customer_events (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    actor_id INTEGER,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_customer_events_customer ON shopkit_customer_events(customer_id, at);
  ALTER TABLE shopkit_customer_sessions ADD COLUMN staff_id INTEGER;`,
  },
  {
    // Reseller: groups (name, notes), a customer's group, and each product's prices per group (tab Reseller).
    name: 'shopkit_0014_resellers',
    sql: `CREATE TABLE shopkit_reseller_groups (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  ALTER TABLE shopkit_customers ADD COLUMN reseller_group_id INTEGER;
  CREATE INDEX shopkit_customers_reseller ON shopkit_customers(reseller_group_id);
  CREATE TABLE shopkit_reseller_prices (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    opt0 INTEGER, opt1 INTEGER, opt2 INTEGER,
    min_qty INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL CHECK(price >= 0),
    PRIMARY KEY (product_id, position)
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_reseller_prices_group ON shopkit_reseller_prices(group_id);`,
  },
  {
    // Diskon: Berdu's seven types with their conditions (id lists as JSON), and the discounts each order kept.
    name: 'shopkit_0015_discounts',
    sql: `CREATE TABLE shopkit_discounts (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    value INTEGER NOT NULL DEFAULT 0,
    max_amount INTEGER,
    free_product TEXT,
    min_total INTEGER,
    min_qty INTEGER,
    payment TEXT,
    customer_ids TEXT NOT NULL DEFAULT '[]',
    group_ids TEXT NOT NULL DEFAULT '[]',
    product_ids TEXT NOT NULL DEFAULT '[]',
    catalog_ids TEXT NOT NULL DEFAULT '[]',
    category_ids TEXT NOT NULL DEFAULT '[]',
    starts_at INTEGER,
    ends_at INTEGER,
    code TEXT NOT NULL DEFAULT '',
    max_uses INTEGER,
    max_per_customer INTEGER,
    stackable INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    tags TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX shopkit_discounts_code ON shopkit_discounts(code) WHERE code <> '';
  CREATE TABLE shopkit_order_discounts (
    order_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    discount_id INTEGER,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    shipping INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (order_id, position)
  ) WITHOUT ROWID;
  CREATE INDEX shopkit_order_discounts_discount ON shopkit_order_discounts(discount_id);`,
  },
  {
    // Template Email: staff's own subject and body for a template; without a row the default (email-templates.ts) applies.
    name: 'shopkit_0016_email_templates',
    sql: `CREATE TABLE shopkit_email_templates (
    key TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
  ) WITHOUT ROWID;`,
  },
  {
    // Scheduled emails: where the order was placed (links in emails the alarm sends) and when its Order Akan Expired and
    // Peringatan Belum Dibayar were handled (sent, or skipped), so each goes once.
    name: 'shopkit_0017_order_reminders',
    sql: `ALTER TABLE shopkit_orders ADD COLUMN origin TEXT;
  ALTER TABLE shopkit_orders ADD COLUMN expiry_warned_at INTEGER;
  ALTER TABLE shopkit_orders ADD COLUMN reminded_at INTEGER;`,
  },
  {
    // Template WhatsApp: named messages staff open in WhatsApp from an order. Starts with a few examples.
    name: 'shopkit_0018_whatsapp_templates',
    sql: `CREATE TABLE shopkit_whatsapp_templates (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    body TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  INSERT INTO shopkit_whatsapp_templates (name, body, position, created_at, updated_at) VALUES
    ('Konfirmasi Pesanan', 'Halo {{ customer_name }}, terima kasih sudah memesan di {{ store_name }}.

Pesanan #{{ order_id }}:
{{ products_with_total }}

Ongkos kirim: {{ shipping_cost }}
Total: {{ order_price }}

Detail dan cara bayar: {{ order_link }}', 0, 0, 0),
    ('Info Pembayaran', 'Halo {{ customer_name }}, pesanan #{{ order_id }} sebesar {{ order_price }} belum kami terima pembayarannya.

Bayar dan konfirmasi di: {{ confirm_payment_link }}

Terima kasih.', 1, 0, 0),
    ('Info Pengiriman', 'Halo {{ customer_name }}, pesanan #{{ order_id }} sudah dikirim lewat {{ tracking_code_courier }}.
Nomor resi: {{ tracking_code }}

Status pesanan: {{ order_link }}', 2, 0, 0),
    ('Terima Kasih', 'Halo {{ customer_name }}, terima kasih sudah berbelanja di {{ store_name }}. Semoga suka dengan pesanannya!', 3, 0, 0);`,
  },
  {
    // Refund Order: the value refunded (null when not refunded) and staff's reason for a refund or a Tolak Refund.
    name: 'shopkit_0019_refunds',
    sql: `ALTER TABLE shopkit_orders ADD COLUMN refund_amount INTEGER;
  ALTER TABLE shopkit_orders ADD COLUMN refund_note TEXT;`,
  },
  {
    // Retur Barang: one return per order (Retur Dikirim, then Retur Diterima), with the items sent back and whether
    // their stock was given back when it arrived.
    name: 'shopkit_0020_returns',
    sql: `CREATE TABLE shopkit_returns (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    courier TEXT NOT NULL,
    resi TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    received_at INTEGER,
    restocked INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE shopkit_return_items (
    return_id INTEGER NOT NULL REFERENCES shopkit_returns(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    qty INTEGER NOT NULL CHECK(qty > 0),
    PRIMARY KEY (return_id, position)
  );`,
  },
  {
    // Draft orders: the staff form as JSON until Tetapkan Order turns it into an order (and deletes the draft).
    name: 'shopkit_0021_drafts',
    sql: `CREATE TABLE shopkit_drafts (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    data TEXT NOT NULL,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_drafts_updated ON shopkit_drafts(updated_at);`,
  },
  {
    // A product that orders name is archived instead of deleted (hidden, out of the lists, restorable).
    name: 'shopkit_0022_product_archive',
    sql: `ALTER TABLE shopkit_products ADD COLUMN archived_at INTEGER;`,
  },
  {
    // Order Custom Labels: sets of coloured statuses; an order without a row in a set shows its default.
    name: 'shopkit_0023_order_labels',
    sql: `CREATE TABLE shopkit_label_sets (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE shopkit_label_statuses (
    id INTEGER PRIMARY KEY,
    set_id INTEGER NOT NULL REFERENCES shopkit_label_sets(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    position INTEGER NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX shopkit_label_statuses_set ON shopkit_label_statuses(set_id, position);
  CREATE TABLE shopkit_order_labels (
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    set_id INTEGER NOT NULL REFERENCES shopkit_label_sets(id) ON DELETE CASCADE,
    status_id INTEGER NOT NULL REFERENCES shopkit_label_statuses(id) ON DELETE CASCADE,
    PRIMARY KEY (order_id, set_id)
  );
  CREATE INDEX shopkit_order_labels_status ON shopkit_order_labels(status_id);`,
  },
  {
    // Spesifikasi Produk: named tables of rows, attached to products.
    name: 'shopkit_0024_spec_tables',
    sql: `CREATE TABLE shopkit_spec_tables (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    rows TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  ALTER TABLE shopkit_products ADD COLUMN spec_table_id INTEGER REFERENCES shopkit_spec_tables(id) ON DELETE SET NULL;`,
  },
  {
    // Digital products: their files and links, a note for the buyer; order items remember they were digital, and an
    // order when its digital delivery mail was queued.
    name: 'shopkit_0025_digital_products',
    sql: `ALTER TABLE shopkit_products ADD COLUMN digital INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shopkit_products ADD COLUMN digital_note TEXT NOT NULL DEFAULT '';
  CREATE TABLE shopkit_digital_files (
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('file', 'link')),
    name TEXT NOT NULL,
    key TEXT,
    url TEXT,
    size INTEGER,
    PRIMARY KEY (product_id, position)
  );
  CREATE INDEX shopkit_digital_files_key ON shopkit_digital_files(key);
  ALTER TABLE shopkit_order_items ADD COLUMN digital INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shopkit_orders ADD COLUMN digital_sent_at INTEGER;`,
  },
  {
    // Pendaftaran Reseller: the page's settings (one row of JSON; open or not is a setting) and customers' applications.
    name: 'shopkit_0026_reseller_signup',
    sql: `CREATE TABLE shopkit_reseller_form (id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL);
  CREATE TABLE shopkit_reseller_applications (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER REFERENCES shopkit_customers(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')),
    phone TEXT NOT NULL,
    district TEXT NOT NULL,
    region_label TEXT NOT NULL,
    answers TEXT NOT NULL,
    group_id INTEGER REFERENCES shopkit_reseller_groups(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',
    decided_by INTEGER,
    decided_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX shopkit_reseller_applications_waiting ON shopkit_reseller_applications(customer_id) WHERE status = 'pending';
  CREATE INDEX shopkit_reseller_applications_status ON shopkit_reseller_applications(status, created_at);`,
  },
  {
    // Checkout Tertinggal: checkouts with an email or phone that did not become orders (rowless: short-lived).
    name: 'shopkit_0027_abandoned_checkouts',
    sql: `CREATE TABLE shopkit_abandoned_checkouts (
    id INTEGER PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    lines TEXT NOT NULL,
    items TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    customer_id INTEGER REFERENCES shopkit_customers(id) ON DELETE SET NULL,
    origin TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    reminded_at INTEGER
  );
  CREATE INDEX shopkit_abandoned_checkouts_email ON shopkit_abandoned_checkouts(email);
  CREATE INDEX shopkit_abandoned_checkouts_updated ON shopkit_abandoned_checkouts(updated_at);`,
  },
  {
    // Bundle: groups of products the buyer picks one from; order items remember the bundle they came in.
    name: 'shopkit_0028_bundles',
    sql: `CREATE TABLE shopkit_bundles (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    image TEXT,
    visibility TEXT NOT NULL CHECK(visibility IN ('public', 'hidden')),
    price_type TEXT NOT NULL CHECK(price_type IN ('total', 'flat', 'cut', 'percent')),
    price_value INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE shopkit_bundle_groups (
    bundle_id INTEGER NOT NULL REFERENCES shopkit_bundles(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    optional TEXT NOT NULL CHECK(optional IN ('no', 'checked', 'unchecked')),
    PRIMARY KEY (bundle_id, position)
  );
  CREATE TABLE shopkit_bundle_options (
    bundle_id INTEGER NOT NULL REFERENCES shopkit_bundles(id) ON DELETE CASCADE,
    group_position INTEGER NOT NULL,
    position INTEGER NOT NULL,
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    PRIMARY KEY (bundle_id, group_position, position)
  );
  CREATE INDEX shopkit_bundle_options_product ON shopkit_bundle_options(product_id);
  ALTER TABLE shopkit_order_items ADD COLUMN bundle_name TEXT;
  ALTER TABLE shopkit_order_items ADD COLUMN bundle_key TEXT;`,
  },
  {
    // Hak akses staf: a row limits a staff account to these permissions (a JSON list); no row is full access.
    name: 'shopkit_0029_staff_access',
    sql: `CREATE TABLE shopkit_staff_access (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    permissions TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );`,
  },
  {
    // Halaman Tambahan: the store's own text pages (about, how to order, returns), in Markdown.
    name: 'shopkit_0030_pages',
    sql: `CREATE TABLE shopkit_pages (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    body TEXT NOT NULL,
    visibility TEXT NOT NULL CHECK(visibility IN ('public', 'hidden', 'link')),
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  },
  {
    // Pembayaran Online (Duitku). `payment_method` gets a new value: SQLite cannot change a CHECK, and rebuilding the
    // orders table would cascade to its items, so the column is copied to a new one that takes its name. Each attempt
    // to pay is one Duitku transaction; `check_at` is when the alarm asks Duitku about it (null: nothing to ask).
    name: 'shopkit_0031_online_payment',
    sql: `ALTER TABLE shopkit_orders ADD COLUMN payment_method_new TEXT NOT NULL DEFAULT 'transfer' CHECK(payment_method_new IN ('transfer', 'cod', 'online'));
  UPDATE shopkit_orders SET payment_method_new = payment_method;
  ALTER TABLE shopkit_orders DROP COLUMN payment_method;
  ALTER TABLE shopkit_orders RENAME COLUMN payment_method_new TO payment_method;
  CREATE TABLE shopkit_online_payments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    merchant_order_id TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'failed', 'expired')),
    reference TEXT NOT NULL DEFAULT '',
    payment_url TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL,
    check_at INTEGER,
    checks INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    paid_at INTEGER
  );
  CREATE INDEX shopkit_online_payments_order ON shopkit_online_payments(order_id);
  CREATE INDEX shopkit_online_payments_check ON shopkit_online_payments(check_at);`,
  },
  {
    // Pre Order (paid in full): a product is pre-order when it has an estimate, either a processing time in days or
    // the date it should be ready. Order items keep the estimate they were sold with.
    name: 'shopkit_0032_preorder',
    sql: `ALTER TABLE shopkit_products ADD COLUMN preorder_days INTEGER;
  ALTER TABLE shopkit_products ADD COLUMN preorder_date TEXT;
  ALTER TABLE shopkit_order_items ADD COLUMN preorder_days INTEGER;
  ALTER TABLE shopkit_order_items ADD COLUMN preorder_date TEXT;`,
  },
  {
    // PO List: periods in which reseller groups fill in quantities first and pay when the goods are nearly ready.
    // Open and closed follow from the times; pay_* and ready_on are planned store dates. Partners' lists come later.
    name: 'shopkit_0033_po_periods',
    sql: `CREATE TABLE shopkit_po_periods (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft', 'published', 'payment', 'finished', 'cancelled')),
    visibility TEXT NOT NULL CHECK(visibility IN ('groups', 'store')),
    group_ids TEXT NOT NULL,
    opens_at INTEGER,
    closes_at INTEGER,
    pay_from TEXT,
    pay_until TEXT,
    ready_on TEXT,
    reduce_percent INTEGER NOT NULL,
    grace_days INTEGER NOT NULL,
    cancel_reason TEXT NOT NULL DEFAULT '',
    published_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_po_periods_status ON shopkit_po_periods(status);
  CREATE TABLE shopkit_po_items (
    id INTEGER PRIMARY KEY,
    period_id INTEGER NOT NULL REFERENCES shopkit_po_periods(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id),
    position INTEGER NOT NULL,
    quota INTEGER,
    max_per_partner INTEGER,
    UNIQUE (period_id, product_id)
  );
  CREATE INDEX shopkit_po_items_product ON shopkit_po_items(product_id);`,
  },
  {
    // Partners' lists. A member is one partner in one period (its customer may be deleted later; the name stays). `peak`
    // is the highest total, `reduced` what staff took off. When the list closes, `settled_at` marks that groups and
    // estimated prices were written down for the reports. `wanted`: how many more a partner needed than there were.
    name: 'shopkit_0034_po_entries',
    sql: `ALTER TABLE shopkit_po_periods ADD COLUMN settled_at INTEGER;
  CREATE TABLE shopkit_po_members (
    id INTEGER PRIMARY KEY,
    period_id INTEGER NOT NULL REFERENCES shopkit_po_periods(id) ON DELETE CASCADE,
    customer_id INTEGER,
    name TEXT NOT NULL,
    group_id INTEGER,
    group_name TEXT NOT NULL,
    peak INTEGER NOT NULL DEFAULT 0,
    reduced INTEGER NOT NULL DEFAULT 0,
    est_subtotal INTEGER,
    est_discount INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE (period_id, customer_id)
  );
  CREATE INDEX shopkit_po_members_customer ON shopkit_po_members(customer_id);
  CREATE TABLE shopkit_po_entries (
    id INTEGER PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES shopkit_po_members(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES shopkit_po_items(id) ON DELETE CASCADE,
    combo TEXT NOT NULL,
    variant TEXT NOT NULL,
    qty INTEGER NOT NULL CHECK(qty >= 0),
    wanted INTEGER NOT NULL DEFAULT 0,
    est_price INTEGER,
    updated_at INTEGER NOT NULL,
    UNIQUE (member_id, item_id, combo)
  );
  CREATE INDEX shopkit_po_entries_item ON shopkit_po_entries(item_id);
  CREATE TABLE shopkit_po_events (
    id INTEGER PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES shopkit_po_members(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    from_qty INTEGER NOT NULL,
    to_qty INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    actor_id INTEGER,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_po_events_member ON shopkit_po_events(member_id);`,
  },
  {
    // Paying from a list: which entry an order item takes its quantity from. What is left is computed from standing orders.
    name: 'shopkit_0035_po_orders',
    sql: `ALTER TABLE shopkit_order_items ADD COLUMN po_entry_id INTEGER;
  CREATE INDEX shopkit_order_items_po_entry ON shopkit_order_items(po_entry_id) WHERE po_entry_id IS NOT NULL;`,
  },
  {
    // After payment opens. A partner's own later deadline and what staff did about an unpaid one; a product the store
    // did not make; and one product's refund inside a paid order, which then leaves it out of shipping and sales.
    // Event kinds: 'qty', 'extend' (partners see both), and 'staff' (staff only).
    name: 'shopkit_0036_po_followup',
    sql: `ALTER TABLE shopkit_po_members ADD COLUMN pay_until TEXT;
  ALTER TABLE shopkit_po_members ADD COLUMN action TEXT;
  ALTER TABLE shopkit_po_members ADD COLUMN action_note TEXT NOT NULL DEFAULT '';
  ALTER TABLE shopkit_po_members ADD COLUMN action_by INTEGER;
  ALTER TABLE shopkit_po_members ADD COLUMN action_at INTEGER;
  ALTER TABLE shopkit_po_events ADD COLUMN kind TEXT NOT NULL DEFAULT 'qty';
  ALTER TABLE shopkit_po_items ADD COLUMN cancelled_at INTEGER;
  ALTER TABLE shopkit_po_items ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
  ALTER TABLE shopkit_po_periods ADD COLUMN finished_at INTEGER;
  ALTER TABLE shopkit_order_items ADD COLUMN refund_amount INTEGER;
  ALTER TABLE shopkit_order_items ADD COLUMN refund_note TEXT;`,
  },
  {
    // PO List emails: the store's address for links in mail the alarm sends, when the next reminder is due, and the
    // deadline each reminder went out for (another deadline gets its own).
    name: 'shopkit_0037_po_mail',
    sql: `ALTER TABLE shopkit_po_periods ADD COLUMN origin TEXT;
  ALTER TABLE shopkit_po_periods ADD COLUMN remind_at INTEGER;
  ALTER TABLE shopkit_po_members ADD COLUMN reminded_3_for TEXT;
  ALTER TABLE shopkit_po_members ADD COLUMN reminded_1_for TEXT;`,
  },
  {
    // PO List reports. What a period came to per partner and product, stored at Selesai and again after a later refund
    // (`cost` null: a paid piece has none). `normal_price`: what a buyer without a group paid when the list closed.
    name: 'shopkit_0038_po_results',
    sql: `ALTER TABLE shopkit_po_entries ADD COLUMN normal_price INTEGER;
  CREATE TABLE shopkit_po_results (
    member_id INTEGER NOT NULL REFERENCES shopkit_po_members(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES shopkit_po_items(id) ON DELETE CASCADE,
    period_id INTEGER NOT NULL REFERENCES shopkit_po_periods(id) ON DELETE CASCADE,
    qty INTEGER NOT NULL,
    paid INTEGER NOT NULL,
    refunded INTEGER NOT NULL,
    on_time INTEGER NOT NULL,
    revenue INTEGER NOT NULL,
    discount INTEGER NOT NULL,
    cost INTEGER,
    PRIMARY KEY (member_id, item_id)
  );
  CREATE INDEX shopkit_po_results_period ON shopkit_po_results(period_id);`,
  },
  {
    // Alamat lacak: an own courier's page for a resi, with {{ tracking_code }}. '' when it has none (tracking-link.ts).
    name: 'shopkit_0039_tracking_url',
    sql: `ALTER TABLE shopkit_couriers ADD COLUMN tracking_url TEXT NOT NULL DEFAULT ''`,
  },
  {
    // Rating & Review (reviews.ts). One review per order and product. `deleted_at`: the buyer deleted a hidden review; its
    // texts are gone (rating 0) and the row only keeps a new one hidden. Products carry the shown reviews' number and sum.
    name: 'shopkit_0040_reviews',
    sql: `CREATE TABLE shopkit_reviews (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES shopkit_products(id) ON DELETE CASCADE,
    order_id INTEGER NOT NULL REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 0 AND 5),
    body TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    reply TEXT NOT NULL DEFAULT '',
    replied_at INTEGER,
    hidden_reason TEXT,
    hidden_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    hidden_at INTEGER,
    deleted_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(order_id, product_id)
  );
  CREATE INDEX shopkit_reviews_product ON shopkit_reviews(product_id, hidden_at, deleted_at, id);
  ALTER TABLE shopkit_products ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shopkit_products ADD COLUMN review_sum INTEGER NOT NULL DEFAULT 0`,
  },
  {
    // Rating & Review: the message staff send to ask for one. Listed only while the feature is on (notifications.ts).
    name: 'shopkit_0041_review_template',
    sql: `INSERT INTO shopkit_whatsapp_templates (name, body, position, created_at, updated_at)
    SELECT 'Minta Ulasan', 'Halo {{ customer_name }}, terima kasih sudah belanja di {{ store_name }}. Semoga barangnya cocok.

Kalau sempat, beri bintang dan ulasan untuk pesanan #{{ order_id }} di sini:
{{ review_link }}

Terima kasih.', coalesce(max(position), -1) + 1, 0, 0 FROM shopkit_whatsapp_templates`,
  },
  {
    // When an order was counted as a purchase for the tracking tags. 0, the default, never counts: orders from before this,
    // and any insert that does not say otherwise (staff's drafts). Checkout writes NULL. No row is rewritten.
    name: 'shopkit_0042_tracked_at',
    sql: 'ALTER TABLE shopkit_orders ADD COLUMN tracked_at INTEGER DEFAULT 0;',
  },
  {
    // Paket B base: net purchases per paid order belonging to a customer. No backfill: existing orders are untouched
    // until settled or recounted. The partial index lets the alarm find only rows that earn and still wait.
    name: 'shopkit_0043_turnover',
    sql: `CREATE TABLE shopkit_turnover (
    order_id INTEGER PRIMARY KEY REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    customer_id INTEGER,
    group_id INTEGER,
    paid_day TEXT NOT NULL,
    net INTEGER NOT NULL CHECK(net >= 0),
    earns INTEGER NOT NULL DEFAULT 0 CHECK(earns IN (0, 1)),
    period_id INTEGER,
    ready_at INTEGER,
    ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0, 1))
  );
  CREATE INDEX shopkit_turnover_customer_period ON shopkit_turnover(customer_id, period_id);
  CREATE INDEX shopkit_turnover_pending ON shopkit_turnover(ready_at) WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL;`,
  },
  {
    // Paket B points: periods (yearly or open-ended), append-only point ledger (per customer and period), and
    // batched settle jobs run by the alarm. No table here is rowless: backups keep all of them.
    name: 'shopkit_0044_points',
    sql: `CREATE TABLE shopkit_point_periods (
    id INTEGER PRIMARY KEY,
    first_day TEXT NOT NULL,
    last_day TEXT,
    usable_until TEXT,
    rupiah_per_point INTEGER NOT NULL CHECK(rupiah_per_point BETWEEN 1000 AND 100000000),
    closed_at INTEGER
  );
  CREATE INDEX shopkit_point_periods_days ON shopkit_point_periods(first_day, last_day);
  CREATE TABLE shopkit_point_entries (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER,
    period_id INTEGER NOT NULL REFERENCES shopkit_point_periods(id),
    delta INTEGER NOT NULL CHECK(delta != 0),
    after INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('order', 'staff', 'expire', 'carry')),
    order_id INTEGER REFERENCES shopkit_orders(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_point_entries_customer_period ON shopkit_point_entries(customer_id, period_id, id);
  CREATE INDEX shopkit_point_entries_period ON shopkit_point_entries(period_id, customer_id);
  CREATE TABLE shopkit_settle_jobs (
    kind TEXT PRIMARY KEY,
    from_day TEXT,
    after_id INTEGER NOT NULL DEFAULT 0
  );`,
  },
  {
    // Paket B stage 1 rewards: rebuild shopkit_point_entries to accept 'redeem' and 'redeem_return' (preserving ids,
    // rows, foreign keys, and indexes), and add rewards, windows, redemptions, per-period allocations, and expiry notice tracking.
    // No table here is rowless: backups keep all of them.
    name: 'shopkit_0045_rewards',
    sql: `CREATE TABLE shopkit_point_entries_new (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER,
    period_id INTEGER NOT NULL REFERENCES shopkit_point_periods(id),
    delta INTEGER NOT NULL CHECK(delta != 0),
    after INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('order', 'staff', 'expire', 'carry', 'redeem', 'redeem_return')),
    order_id INTEGER REFERENCES shopkit_orders(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at INTEGER NOT NULL
  );
  INSERT INTO shopkit_point_entries_new (id, customer_id, period_id, delta, after, kind, order_id, reason, actor_id, at)
    SELECT id, customer_id, period_id, delta, after, kind, order_id, reason, actor_id, at FROM shopkit_point_entries;
  DROP TABLE shopkit_point_entries;
  ALTER TABLE shopkit_point_entries_new RENAME TO shopkit_point_entries;
  CREATE INDEX shopkit_point_entries_customer_period ON shopkit_point_entries(customer_id, period_id, id);
  CREATE INDEX shopkit_point_entries_period ON shopkit_point_entries(period_id, customer_id);
  CREATE TABLE shopkit_rewards (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    points INTEGER NOT NULL CHECK(points >= 1),
    description TEXT NOT NULL DEFAULT '',
    image TEXT,
    stock INTEGER CHECK(stock IS NULL OR stock >= 0),
    visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0, 1)),
    position INTEGER NOT NULL DEFAULT 0,
    requires TEXT NOT NULL DEFAULT 'none' CHECK(requires IN ('none', 'bank', 'address')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_rewards_order ON shopkit_rewards(visible, position, id);
  CREATE TABLE shopkit_reward_windows (
    id INTEGER PRIMARY KEY,
    period_id INTEGER NOT NULL REFERENCES shopkit_point_periods(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    first_day TEXT NOT NULL,
    last_day TEXT NOT NULL CHECK(last_day >= first_day),
    max_per_customer INTEGER CHECK(max_per_customer IS NULL OR max_per_customer >= 1),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_reward_windows_period ON shopkit_reward_windows(period_id, first_day, last_day);
  CREATE TABLE shopkit_redemptions (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    customer_id INTEGER,
    reward_id INTEGER NOT NULL REFERENCES shopkit_rewards(id),
    reward_name TEXT NOT NULL,
    points_each INTEGER NOT NULL CHECK(points_each >= 1),
    qty INTEGER NOT NULL CHECK(qty >= 1),
    stock_taken INTEGER NOT NULL DEFAULT 0 CHECK(stock_taken >= 0),
    points_total INTEGER NOT NULL CHECK(points_total >= 1),
    voided_points INTEGER NOT NULL DEFAULT 0 CHECK(voided_points >= 0),
    window_id INTEGER REFERENCES shopkit_reward_windows(id),
    limit_year TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('waiting', 'approved', 'done', 'rejected', 'cancelled')),
    requires TEXT NOT NULL CHECK(requires IN ('none', 'bank', 'address')),
    bank_name TEXT,
    bank_number TEXT,
    bank_owner TEXT,
    address_json TEXT,
    note TEXT NOT NULL DEFAULT '',
    reject_reason TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    idempotency_key TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    approved_at INTEGER,
    done_at INTEGER,
    rejected_at INTEGER,
    cancelled_at INTEGER
  );
  CREATE UNIQUE INDEX shopkit_redemptions_idempotency ON shopkit_redemptions(customer_id, idempotency_key) WHERE customer_id IS NOT NULL AND idempotency_key IS NOT NULL;
  CREATE INDEX shopkit_redemptions_customer_status ON shopkit_redemptions(customer_id, status);
  CREATE INDEX shopkit_redemptions_status ON shopkit_redemptions(status, id);
  CREATE INDEX shopkit_redemptions_window ON shopkit_redemptions(customer_id, window_id);
  CREATE INDEX shopkit_redemptions_year ON shopkit_redemptions(customer_id, limit_year);
  CREATE TABLE shopkit_redemption_points (
    redemption_id INTEGER NOT NULL REFERENCES shopkit_redemptions(id) ON DELETE CASCADE,
    period_id INTEGER NOT NULL REFERENCES shopkit_point_periods(id),
    points INTEGER NOT NULL CHECK(points > 0),
    PRIMARY KEY (redemption_id, period_id)
  );
  CREATE TABLE shopkit_point_expiry_notices (
    customer_id INTEGER NOT NULL REFERENCES shopkit_customers(id) ON DELETE CASCADE,
    period_id INTEGER NOT NULL REFERENCES shopkit_point_periods(id),
    sent_at INTEGER NOT NULL,
    PRIMARY KEY (customer_id, period_id)
  );
  ALTER TABLE shopkit_point_periods ADD COLUMN warn_done_day TEXT;
  ALTER TABLE shopkit_point_periods ADD COLUMN warn_pass_day TEXT;
  ALTER TABLE shopkit_point_periods ADD COLUMN warn_after_id INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    // Paket B 16d part 1: pacing state for the "Sejak 1 Januari" count job (200/step, 1 min apart, 8,000/day) and a
    // partial index on paid_at so count-preview and count batches stay cheap on 5,000+ orders.
    name: 'shopkit_0046_count_pacing',
    sql: `ALTER TABLE shopkit_settle_jobs ADD COLUMN next_at INTEGER;
  ALTER TABLE shopkit_settle_jobs ADD COLUMN day TEXT;
  ALTER TABLE shopkit_settle_jobs ADD COLUMN done_today INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shopkit_settle_jobs ADD COLUMN done_total INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shopkit_settle_jobs ADD COLUMN total INTEGER;
  CREATE INDEX shopkit_orders_paid_at ON shopkit_orders(paid_at) WHERE paid_at IS NOT NULL;`,
  },
  {
    // Paket B 16e part 1: indexes so /akun/poin history and requests pagination stay under 200 rows read per visit.
    name: 'shopkit_0047_store_points_indexes',
    sql: `CREATE INDEX shopkit_point_entries_customer_id ON shopkit_point_entries(customer_id, id DESC);
  CREATE INDEX shopkit_redemptions_customer_id ON shopkit_redemptions(customer_id, id DESC);`,
  },
  {
    // Pre-0.3.0 repair: partial covering index for admin Home's `unshipped` count (and unshipped order tab)
    // so mature stores with 5k–50k delivered orders only read rows that are still unshipped.
    name: 'shopkit_0048_orders_unshipped',
    sql: `CREATE INDEX shopkit_orders_unshipped ON shopkit_orders(payment_status) WHERE shipping_status = 'unshipped';`,
  },
  {
    // 0.3.1 Part 1 (redo): exact (payment_status, shipping_status) count table kept by SQL triggers (survives DO sleep
    // and writes), plus one partial index for rare shipping states (packed, partial, return_*) so normal orders pay 0
    // index writes on that index. backup/dump.ts dumps all tables+INSERTs before CREATE TRIGGER, so restores do not double-count.
    name: 'shopkit_0049_order_counts',
    sql: `CREATE TABLE shopkit_order_counts (
    payment_status TEXT NOT NULL,
    shipping_status TEXT NOT NULL,
    n INTEGER NOT NULL,
    PRIMARY KEY (payment_status, shipping_status)
  ) WITHOUT ROWID;
  INSERT INTO shopkit_order_counts (payment_status, shipping_status, n)
    SELECT payment_status, shipping_status, count(*) FROM shopkit_orders GROUP BY payment_status, shipping_status;
  CREATE TRIGGER shopkit_order_counts_ins AFTER INSERT ON shopkit_orders
  BEGIN
    INSERT INTO shopkit_order_counts (payment_status, shipping_status, n)
    VALUES (NEW.payment_status, NEW.shipping_status, 1)
    ON CONFLICT (payment_status, shipping_status) DO UPDATE SET n = n + 1;
  END;
  CREATE TRIGGER shopkit_order_counts_del AFTER DELETE ON shopkit_orders
  BEGIN
    UPDATE shopkit_order_counts SET n = n - 1
    WHERE payment_status = OLD.payment_status AND shipping_status = OLD.shipping_status;
  END;
  CREATE TRIGGER shopkit_order_counts_upd AFTER UPDATE OF payment_status, shipping_status ON shopkit_orders
  WHEN NEW.payment_status <> OLD.payment_status OR NEW.shipping_status <> OLD.shipping_status
  BEGIN
    UPDATE shopkit_order_counts SET n = n - 1
    WHERE payment_status = OLD.payment_status AND shipping_status = OLD.shipping_status;
    INSERT INTO shopkit_order_counts (payment_status, shipping_status, n)
    VALUES (NEW.payment_status, NEW.shipping_status, 1)
    ON CONFLICT (payment_status, shipping_status) DO UPDATE SET n = n + 1;
  END;
  CREATE INDEX shopkit_orders_rare_ship ON shopkit_orders(shipping_status, id)
    WHERE shipping_status IN ('packed', 'partial', 'return_sent', 'return_received');`,
  },
  // Paket B Stage 2 (16f): balance ledger (append-only, CHECK after >= 0, stores booking month so timezone changes never break Cocokkan),
  // per-customer cached balance row (with nullable valid_until ready for expiry), O(1) total summary, and monthly in/out by kind summary.
  {
    name: 'shopkit_0050_balance',
    sql: `CREATE TABLE shopkit_balance_entries (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER,
    delta INTEGER NOT NULL CHECK(delta != 0),
    after INTEGER NOT NULL CHECK(after >= 0),
    kind TEXT NOT NULL CHECK(kind IN ('staff', 'point_convert', 'commission', 'order_pay', 'order_return', 'refund', 'expire')),
    month TEXT NOT NULL,
    order_id INTEGER REFERENCES shopkit_orders(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_balance_entries_customer_id ON shopkit_balance_entries(customer_id, id DESC);
  CREATE INDEX shopkit_balance_entries_at ON shopkit_balance_entries(at, kind);
  CREATE TABLE shopkit_customer_balances (
    customer_id INTEGER PRIMARY KEY REFERENCES shopkit_customers(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount >= 0),
    valid_until TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_customer_balances_positive ON shopkit_customer_balances(amount DESC, customer_id) WHERE amount > 0;
  CREATE TABLE shopkit_balance_totals (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    total_held INTEGER NOT NULL DEFAULT 0 CHECK(total_held >= 0),
    customer_count INTEGER NOT NULL DEFAULT 0 CHECK(customer_count >= 0)
  );
  INSERT INTO shopkit_balance_totals (id, total_held, customer_count) VALUES (1, 0, 0);
  CREATE TABLE shopkit_balance_monthly (
    month TEXT NOT NULL,
    kind TEXT NOT NULL,
    in_amount INTEGER NOT NULL DEFAULT 0,
    out_amount INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (month, kind)
  ) WITHOUT ROWID;`,
  },
  {
    // Paket B Stage 2 (16f Part 2): balance expiry (PADG 32/2025 art. 47 (2) d). Tracks last warning date and last
    // credit day per customer, partial indexes for O(1) due checks and unwarned 30-day reminders, and a 1-row alarm state.
    name: 'shopkit_0051_balance_expiry',
    sql: `ALTER TABLE shopkit_customer_balances ADD COLUMN warn_until TEXT;
  ALTER TABLE shopkit_customer_balances ADD COLUMN last_credit_day TEXT;
  CREATE INDEX shopkit_customer_balances_expiry ON shopkit_customer_balances(valid_until, customer_id)
    WHERE amount > 0 AND valid_until IS NOT NULL;
  CREATE INDEX shopkit_customer_balances_warn ON shopkit_customer_balances(valid_until, customer_id)
    WHERE amount > 0 AND valid_until IS NOT NULL AND (warn_until IS NULL OR warn_until <> valid_until);
  CREATE TABLE shopkit_balance_alarm (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    warn_pass_day TEXT,
    warn_after_day TEXT,
    warn_after_id INTEGER NOT NULL DEFAULT 0,
    warn_done_day TEXT
  );
  INSERT INTO shopkit_balance_alarm (id, warn_pass_day, warn_after_day, warn_after_id, warn_done_day) VALUES (1, NULL, NULL, 0, NULL);`,
  },
  {
    // Paket B Stage 2 (16g): ADD COLUMN only (recreating payment_method would write 100,378 rows at 50k orders,
    // exceeding Cloudflare's 100k/day Free Plan limit; ADD COLUMN writes ~3 rows regardless of table size).
    name: 'shopkit_0052_order_balance',
    sql: `ALTER TABLE shopkit_orders ADD COLUMN balance_used INTEGER NOT NULL DEFAULT 0 CHECK(balance_used >= 0);
  ALTER TABLE shopkit_orders ADD COLUMN balance_state TEXT NOT NULL DEFAULT 'none' CHECK(balance_state IN ('none', 'held', 'returned'));
  ALTER TABLE shopkit_orders ADD COLUMN balance_full INTEGER NOT NULL DEFAULT 0 CHECK(balance_full IN (0, 1));
  ALTER TABLE shopkit_orders ADD COLUMN checkout_key TEXT;
  CREATE UNIQUE INDEX shopkit_orders_checkout_key ON shopkit_orders(checkout_key) WHERE checkout_key IS NOT NULL;
  CREATE INDEX shopkit_orders_balance_held ON shopkit_orders(customer_id) WHERE balance_state = 'held';`,
  },
  {
    // Paket B Stage 2 (16i): store exact balance/money refund split per refund (ADD COLUMN only; zero table rebuild).
    name: 'shopkit_0053_mixed_refunds',
    sql: `ALTER TABLE shopkit_orders ADD COLUMN refund_balance INTEGER NOT NULL DEFAULT 0 CHECK(refund_balance >= 0);
  ALTER TABLE shopkit_orders ADD COLUMN refund_money INTEGER NOT NULL DEFAULT 0 CHECK(refund_money >= 0);
  ALTER TABLE shopkit_order_items ADD COLUMN refund_balance INTEGER NOT NULL DEFAULT 0 CHECK(refund_balance >= 0);
  ALTER TABLE shopkit_order_items ADD COLUMN refund_money INTEGER NOT NULL DEFAULT 0 CHECK(refund_money >= 0);`,
  },
  {
    // Paket B Stage 2 (16j): link point conversions to balance entries without rebuilding shopkit_point_entries (ADD COLUMN only).
    // No forward REFERENCES clause to shopkit_balance_entries (created in 0050, later in sqlite_master) since both ledgers are append-only.
    name: 'shopkit_0054_point_convert',
    sql: `ALTER TABLE shopkit_point_entries ADD COLUMN balance_entry_id INTEGER;
  CREATE TABLE shopkit_point_conversions (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER,
    idempotency_key TEXT NOT NULL,
    points INTEGER NOT NULL CHECK(points >= 1),
    point_value INTEGER NOT NULL CHECK(point_value >= 1),
    amount INTEGER NOT NULL CHECK(amount >= 1),
    balance_entry_id INTEGER REFERENCES shopkit_balance_entries(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(customer_id, idempotency_key)
  );
  CREATE INDEX shopkit_point_conversions_customer ON shopkit_point_conversions(customer_id, id DESC);`,
  },
  {
    // Paket B Stage 3 (16k): affiliates program, terms versions, agreements, and retired codes (no order columns yet).
    name: 'shopkit_0055_affiliates',
    sql: `CREATE TABLE shopkit_affiliate_terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL UNIQUE,
    body TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE shopkit_affiliates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER REFERENCES shopkit_customers(id) ON DELETE SET NULL,
    code TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK(status IN ('waiting', 'pending_terms', 'active', 'rejected', 'stopped')),
    payout_method TEXT NOT NULL DEFAULT 'bank' CHECK(payout_method IN ('bank', 'balance')),
    bank_name TEXT,
    bank_number TEXT,
    bank_owner TEXT,
    reason TEXT NOT NULL DEFAULT '',
    agreed_version INTEGER,
    agreed_at INTEGER,
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX shopkit_affiliates_customer ON shopkit_affiliates(customer_id) WHERE customer_id IS NOT NULL;
  CREATE INDEX shopkit_affiliates_status ON shopkit_affiliates(status, id DESC);
  CREATE TABLE shopkit_affiliate_agreements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    affiliate_id INTEGER NOT NULL REFERENCES shopkit_affiliates(id) ON DELETE CASCADE,
    customer_id INTEGER REFERENCES shopkit_customers(id) ON DELETE SET NULL,
    version INTEGER NOT NULL,
    agreed_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_affiliate_agreements_aff ON shopkit_affiliate_agreements(affiliate_id, version DESC);
  CREATE TABLE shopkit_affiliate_retired_codes (
    code TEXT PRIMARY KEY,
    retired_at INTEGER NOT NULL
  );`,
  },
  {
    // Paket B Stage 3 (16l): affiliate coupon tick on discounts and per-order attribution table (no column on shopkit_orders).
    name: 'shopkit_0056_order_affiliates',
    sql: `ALTER TABLE shopkit_discounts ADD COLUMN affiliate INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE shopkit_order_affiliates (
    order_id INTEGER PRIMARY KEY REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    affiliate_id INTEGER NOT NULL REFERENCES shopkit_affiliates(id),
    rate REAL NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('link', 'coupon')),
    coupon_code TEXT,
    no_commission_reason TEXT CHECK(no_commission_reason IS NULL OR no_commission_reason IN ('own_purchase', 'reseller')),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_order_affiliates_aff ON shopkit_order_affiliates(affiliate_id, order_id DESC);`,
  },
  {
    // Paket B Stage 3 (16m Part 1): affiliate commissions, append-only ledger, trigger-maintained counts, balances, and alarm pacing.
    name: 'shopkit_0057_commissions',
    sql: `CREATE TABLE shopkit_commissions (
    order_id INTEGER PRIMARY KEY REFERENCES shopkit_orders(id) ON DELETE CASCADE,
    affiliate_id INTEGER NOT NULL REFERENCES shopkit_affiliates(id),
    rate REAL NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('link', 'coupon')),
    coupon_code TEXT,
    net INTEGER NOT NULL DEFAULT 0,
    amount INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL CHECK(state IN ('waiting_payment', 'pending', 'ready', 'paid', 'cancelled')),
    staff_cancelled INTEGER NOT NULL DEFAULT 0,
    cancel_reason TEXT,
    ready_at INTEGER,
    ready_day TEXT,
    paid_payout_id INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_commissions_aff_order ON shopkit_commissions(affiliate_id, order_id DESC);
  CREATE INDEX shopkit_commissions_aff_state ON shopkit_commissions(affiliate_id, state, order_id DESC);
  CREATE INDEX shopkit_commissions_state_order ON shopkit_commissions(state, order_id DESC);
  CREATE INDEX shopkit_commissions_pending_ready ON shopkit_commissions(ready_at) WHERE state = 'pending' AND ready_at IS NOT NULL;
  CREATE INDEX shopkit_commissions_ready_day ON shopkit_commissions(ready_day, affiliate_id) WHERE state = 'ready';
  CREATE TABLE shopkit_commission_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    affiliate_id INTEGER NOT NULL REFERENCES shopkit_affiliates(id),
    order_id INTEGER REFERENCES shopkit_orders(id) ON DELETE SET NULL,
    delta INTEGER NOT NULL CHECK(delta <> 0),
    after INTEGER NOT NULL CHECK(typeof(after) = 'integer'),
    kind TEXT NOT NULL CHECK(kind IN ('order', 'order_adjust', 'staff', 'payout', 'payout_cancel')),
    effective_day TEXT NOT NULL,
    base_day TEXT,
    reason TEXT NOT NULL DEFAULT '',
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    idempotency_key TEXT UNIQUE,
    at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_commission_entries_aff ON shopkit_commission_entries(affiliate_id, id DESC);
  CREATE INDEX shopkit_commission_entries_order ON shopkit_commission_entries(order_id, id ASC) WHERE order_id IS NOT NULL;
  CREATE INDEX shopkit_commission_entries_eff ON shopkit_commission_entries(affiliate_id, effective_day);
  CREATE TABLE shopkit_commission_counts (
    state TEXT PRIMARY KEY,
    n INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;
  INSERT INTO shopkit_commission_counts (state, n) VALUES
    ('waiting_payment', 0), ('pending', 0), ('ready', 0), ('paid', 0), ('cancelled', 0);
  CREATE TRIGGER shopkit_commissions_ai AFTER INSERT ON shopkit_commissions BEGIN
    UPDATE shopkit_commission_counts SET n = n + 1 WHERE state = NEW.state;
  END;
  CREATE TRIGGER shopkit_commissions_ad AFTER DELETE ON shopkit_commissions BEGIN
    UPDATE shopkit_commission_counts SET n = n - 1 WHERE state = OLD.state;
  END;
  CREATE TRIGGER shopkit_commissions_au AFTER UPDATE OF state ON shopkit_commissions WHEN OLD.state <> NEW.state BEGIN
    UPDATE shopkit_commission_counts SET n = n - 1 WHERE state = OLD.state;
    UPDATE shopkit_commission_counts SET n = n + 1 WHERE state = NEW.state;
  END;
  CREATE TABLE shopkit_affiliate_balances (
    affiliate_id INTEGER PRIMARY KEY REFERENCES shopkit_affiliates(id),
    total_balance INTEGER NOT NULL DEFAULT 0,
    ready_unpaid INTEGER NOT NULL DEFAULT 0,
    pending_amount INTEGER NOT NULL DEFAULT 0,
    paid_total INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE shopkit_commission_jobs (
    kind TEXT PRIMARY KEY,
    day TEXT,
    done_today INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER
  ) WITHOUT ROWID;`,
  },
  {
    // Paket B Stage 3 (16m Part 2): affiliate payouts, optional tax deduction snapshot, and lookup indexes.
    name: 'shopkit_0058_affiliate_payouts',
    sql: `CREATE TABLE shopkit_affiliate_payouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    affiliate_id INTEGER NOT NULL REFERENCES shopkit_affiliates(id),
    method TEXT NOT NULL CHECK(method IN ('bank', 'balance')),
    gross_amount INTEGER NOT NULL CHECK(gross_amount > 0),
    tax_amount INTEGER NOT NULL DEFAULT 0 CHECK(tax_amount >= 0 AND tax_amount < gross_amount),
    net_amount INTEGER NOT NULL CHECK(net_amount > 0 AND net_amount = gross_amount - tax_amount),
    months TEXT NOT NULL,
    cutoff_day TEXT NOT NULL,
    paid_date TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    bank_name TEXT,
    bank_number TEXT,
    bank_owner TEXT,
    status TEXT NOT NULL DEFAULT 'paid' CHECK(status IN ('paid', 'cancelled')),
    cancel_reason TEXT,
    cancelled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    cancelled_at INTEGER,
    balance_entry_id INTEGER REFERENCES shopkit_balance_entries(id) ON DELETE SET NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX shopkit_affiliate_payouts_aff ON shopkit_affiliate_payouts(affiliate_id, id DESC);
  CREATE INDEX shopkit_affiliate_payouts_status ON shopkit_affiliate_payouts(status, id DESC);
  CREATE INDEX shopkit_commissions_payout ON shopkit_commissions(paid_payout_id) WHERE paid_payout_id IS NOT NULL;
  CREATE INDEX shopkit_affiliate_balances_pos ON shopkit_affiliate_balances(total_balance DESC, affiliate_id) WHERE total_balance > 0;`,
  },
]

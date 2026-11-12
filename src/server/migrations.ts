export type Migration = { name: string; sql: string }
type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Append only. Never rename or edit an entry once any database has applied it.
// Starter migrations use a numeric prefix (0001_*); downstream branches and projects use their own prefix (cms_0001_*).
export const migrations: Migration[] = [
  {
    name: '0001_auth',
    sql: `CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE CHECK(length(username) BETWEEN 3 AND 40 AND username NOT GLOB '*[^a-z0-9_-]*'),
    password_hash TEXT NOT NULL CHECK(length(password_hash) BETWEEN 1 AND 255),
    role TEXT NOT NULL CHECK(role IN ('admin', 'member')),
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))
  );
  CREATE TABLE auth_sessions (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
  CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
  CREATE TABLE auth_attempts (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL CHECK(attempts > 0),
    reset_at INTEGER NOT NULL
  );
  CREATE INDEX auth_attempts_expiry ON auth_attempts(reset_at);`,
  },
  {
    name: '0002_notes',
    sql: `CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX notes_user ON notes(user_id, updated_at DESC);`,
  },
  {
    // SQLite cannot add a column with a non-constant default, so existing accounts are backfilled with the migration time
    // and new accounts get their value from the INSERT statements in features/auth/server.ts.
    name: '0003_users_created_at',
    sql: `ALTER TABLE users ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
  UPDATE users SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`,
  },
  {
    // One row per saved key. `value` is JSON. A missing row means the default from the declaration.
    name: '0004_settings',
    sql: `CREATE TABLE settings (
    key TEXT PRIMARY KEY CHECK(length(key) BETWEEN 3 AND 100),
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );`,
  },
  // Restaurant POS (docs/resto). Downstream prefix `resto_`; append further resto_000N entries below.
  {
    name: 'resto_0001_company',
    sql: `CREATE TABLE resto_companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE resto_outlets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    code TEXT NOT NULL CHECK(length(code) BETWEEN 2 AND 8 AND code NOT GLOB '*[^A-Z0-9]*'),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 300),
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta' CHECK(length(timezone) BETWEEN 1 AND 64),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, code),
    UNIQUE (id, company_id)
  );
  CREATE TABLE resto_members (
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    is_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_admin IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (company_id, user_id)
  );
  CREATE INDEX resto_members_user ON resto_members(user_id);
  CREATE TABLE resto_outlet_staff (
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('supervisor', 'cashier', 'waiter', 'kitchen')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (outlet_id, user_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (company_id, user_id) REFERENCES resto_members(company_id, user_id)
  );
  CREATE INDEX resto_outlet_staff_user ON resto_outlet_staff(user_id);
  CREATE TABLE resto_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    outlet_id INTEGER REFERENCES resto_outlets(id),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    entity TEXT NOT NULL CHECK(length(entity) BETWEEN 1 AND 50),
    entity_id TEXT CHECK(entity_id IS NULL OR length(entity_id) <= 64),
    action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 50),
    reason TEXT CHECK(reason IS NULL OR length(reason) <= 300),
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX resto_audit_company ON resto_audit(company_id, id);
  CREATE INDEX resto_audit_outlet ON resto_audit(outlet_id, id);
  CREATE TRIGGER resto_audit_no_update BEFORE UPDATE ON resto_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
  CREATE TRIGGER resto_audit_no_delete BEFORE DELETE ON resto_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;`,
  },
  {
    name: 'resto_0002_outlet_setup',
    sql: `ALTER TABLE resto_outlets ADD COLUMN receipt_header TEXT NOT NULL DEFAULT '' CHECK(length(receipt_header) <= 300);
  ALTER TABLE resto_outlets ADD COLUMN receipt_footer TEXT NOT NULL DEFAULT '' CHECK(length(receipt_footer) <= 300);
  ALTER TABLE resto_audit ADD COLUMN detail TEXT CHECK(detail IS NULL OR length(detail) <= 300);
  CREATE TABLE resto_stations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 50),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (outlet_id, name),
    UNIQUE (id, outlet_id)
  );
  CREATE TABLE resto_station_staff (
    station_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (station_id, user_id),
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id),
    FOREIGN KEY (outlet_id, user_id) REFERENCES resto_outlet_staff(outlet_id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX resto_station_staff_user ON resto_station_staff(outlet_id, user_id);
  CREATE TABLE resto_tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    label TEXT NOT NULL COLLATE NOCASE CHECK(length(label) BETWEEN 1 AND 20),
    area TEXT NOT NULL DEFAULT '' CHECK(length(area) <= 50),
    capacity INTEGER CHECK(capacity IS NULL OR capacity BETWEEN 1 AND 500),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (outlet_id, label),
    UNIQUE (id, outlet_id)
  );`,
  },
  {
    name: 'resto_0003_catalog_menu',
    sql: `CREATE TABLE resto_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 50),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, name),
    UNIQUE (id, company_id)
  );
  CREATE TABLE resto_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    category_id INTEGER,
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 100),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 300),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, name),
    UNIQUE (id, company_id),
    FOREIGN KEY (category_id, company_id) REFERENCES resto_categories(id, company_id)
  );
  CREATE TABLE resto_modifiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 50),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, name),
    UNIQUE (id, company_id)
  );
  CREATE TABLE resto_product_modifiers (
    product_id INTEGER NOT NULL,
    modifier_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    required INTEGER NOT NULL DEFAULT 0 CHECK(required IN (0, 1)),
    is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
    PRIMARY KEY (product_id, modifier_id),
    FOREIGN KEY (product_id, company_id) REFERENCES resto_products(id, company_id),
    FOREIGN KEY (modifier_id, company_id) REFERENCES resto_modifiers(id, company_id)
  );
  CREATE TABLE resto_menu_items (
    outlet_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 10000000000),
    published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0, 1)),
    available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0, 1)),
    station_id INTEGER,
    skip_kitchen INTEGER NOT NULL DEFAULT 0 CHECK(skip_kitchen IN (0, 1)),
    PRIMARY KEY (outlet_id, product_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (product_id, company_id) REFERENCES resto_products(id, company_id),
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id),
    CHECK (skip_kitchen = 0 OR station_id IS NULL),
    CHECK (published = 0 OR skip_kitchen = 1 OR station_id IS NOT NULL)
  );
  CREATE INDEX resto_menu_items_station ON resto_menu_items(station_id);
  CREATE TABLE resto_outlet_modifiers (
    outlet_id INTEGER NOT NULL,
    modifier_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 10000000000),
    available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0, 1)),
    PRIMARY KEY (outlet_id, modifier_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (modifier_id, company_id) REFERENCES resto_modifiers(id, company_id)
  );`,
  },
  {
    name: 'resto_0004_bills',
    sql: `CREATE TABLE resto_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    number TEXT NOT NULL CHECK(length(number) BETWEEN 1 AND 40),
    business_date TEXT NOT NULL CHECK(business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    seq INTEGER NOT NULL CHECK(seq >= 1),
    service_type TEXT NOT NULL CHECK(service_type IN ('DINE_IN', 'TAKEAWAY')),
    service_mode TEXT NOT NULL CHECK(service_mode IN ('PREPAID', 'POSTPAID')),
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'PAID', 'CANCELED')),
    table_id INTEGER,
    customer_name TEXT NOT NULL DEFAULT '' CHECK(length(customer_name) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 300),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    canceled_by INTEGER REFERENCES users(id),
    canceled_at TEXT,
    cancel_reason TEXT CHECK(cancel_reason IS NULL OR length(cancel_reason) <= 300),
    closed_by INTEGER REFERENCES users(id),
    closed_at TEXT,
    UNIQUE (outlet_id, number),
    UNIQUE (outlet_id, business_date, seq),
    UNIQUE (id, outlet_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (table_id, outlet_id) REFERENCES resto_tables(id, outlet_id),
    CHECK (service_type = 'DINE_IN' OR table_id IS NULL)
  );
  CREATE INDEX resto_bills_active ON resto_bills(outlet_id, status, closed_at);
  CREATE INDEX resto_bills_table ON resto_bills(table_id);
  CREATE TABLE resto_bill_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    unit_price INTEGER NOT NULL CHECK(unit_price BETWEEN 0 AND 10000000000),
    qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 1000),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 200),
    station_id INTEGER,
    station_name TEXT,
    skip_kitchen INTEGER NOT NULL DEFAULT 0 CHECK(skip_kitchen IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'ADDED' CHECK(status IN ('ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID')),
    status_reason TEXT CHECK(status_reason IS NULL OR length(status_reason) <= 300),
    status_changed_by INTEGER REFERENCES users(id),
    status_changed_at TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (product_id, company_id) REFERENCES resto_products(id, company_id),
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id)
  );
  CREATE INDEX resto_bill_items_bill ON resto_bill_items(bill_id);
  CREATE INDEX resto_bill_items_station ON resto_bill_items(station_id, status);
  CREATE TABLE resto_bill_item_modifiers (
    item_id INTEGER NOT NULL REFERENCES resto_bill_items(id),
    modifier_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 10000000000),
    PRIMARY KEY (item_id, modifier_id)
  );
  CREATE TABLE resto_bill_counters (
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    business_date TEXT NOT NULL,
    last_seq INTEGER NOT NULL,
    PRIMARY KEY (outlet_id, business_date)
  );
  CREATE TABLE resto_operations (
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    key TEXT NOT NULL CHECK(length(key) BETWEEN 8 AND 64),
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    result TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (outlet_id, key)
  );`,
  },
  {
    name: 'resto_0005_fulfillment',
    sql: `ALTER TABLE resto_bill_items ADD COLUMN sent_at TEXT;
  CREATE INDEX resto_bill_items_outlet_status ON resto_bill_items(outlet_id, status);
  CREATE TABLE resto_item_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES resto_bill_items(id),
    from_status TEXT NOT NULL CHECK(from_status IN ('ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID')),
    to_status TEXT NOT NULL CHECK(to_status IN ('ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID')),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    at TEXT NOT NULL,
    reason TEXT CHECK(reason IS NULL OR length(reason) <= 300),
    settled INTEGER NOT NULL CHECK(settled IN (0, 1))
  );
  CREATE INDEX resto_item_events_item ON resto_item_events(item_id, id);
  CREATE TRIGGER resto_item_events_no_update BEFORE UPDATE ON resto_item_events BEGIN SELECT RAISE(ABORT, 'item events are append-only'); END;
  CREATE TRIGGER resto_item_events_no_delete BEFORE DELETE ON resto_item_events BEGIN SELECT RAISE(ABORT, 'item events are append-only'); END;`,
  },
  {
    name: 'resto_0006_settlement',
    sql: `CREATE TABLE resto_settlements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL UNIQUE,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    business_date TEXT NOT NULL CHECK(business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    total INTEGER NOT NULL CHECK(typeof(total) = 'integer' AND total BETWEEN 0 AND 10000000000),
    cash_tendered INTEGER CHECK(cash_tendered IS NULL OR (typeof(cash_tendered) = 'integer' AND cash_tendered BETWEEN 0 AND 10000000000)),
    cash_change INTEGER CHECK(cash_change IS NULL OR (typeof(cash_change) = 'integer' AND cash_change BETWEEN 0 AND 10000000000)),
    settled_by INTEGER NOT NULL REFERENCES users(id),
    settled_at TEXT NOT NULL,
    UNIQUE (id, outlet_id),
    CHECK ((cash_tendered IS NULL) = (cash_change IS NULL)),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id)
  );
  CREATE INDEX resto_settlements_day ON resto_settlements(outlet_id, business_date);
  CREATE TABLE resto_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    settlement_id INTEGER NOT NULL,
    bill_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('CASH', 'QRIS', 'TRANSFER', 'DEBIT', 'CREDIT', 'OTHER')),
    amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount BETWEEN 1 AND 10000000000),
    reference TEXT CHECK(reference IS NULL OR length(reference) <= 100),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    at TEXT NOT NULL,
    FOREIGN KEY (settlement_id, outlet_id) REFERENCES resto_settlements(id, outlet_id),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id)
  );
  CREATE INDEX resto_payments_settlement ON resto_payments(settlement_id);
  CREATE TABLE resto_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL UNIQUE,
    settlement_id INTEGER NOT NULL UNIQUE,
    outlet_id INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (settlement_id, outlet_id) REFERENCES resto_settlements(id, outlet_id)
  );
  CREATE TRIGGER resto_settlements_no_update BEFORE UPDATE ON resto_settlements BEGIN SELECT RAISE(ABORT, 'settlements are append-only'); END;
  CREATE TRIGGER resto_settlements_no_delete BEFORE DELETE ON resto_settlements BEGIN SELECT RAISE(ABORT, 'settlements are append-only'); END;
  CREATE TRIGGER resto_payments_no_update BEFORE UPDATE ON resto_payments BEGIN SELECT RAISE(ABORT, 'payments are append-only'); END;
  CREATE TRIGGER resto_payments_no_delete BEFORE DELETE ON resto_payments BEGIN SELECT RAISE(ABORT, 'payments are append-only'); END;
  CREATE TRIGGER resto_receipts_no_update BEFORE UPDATE ON resto_receipts BEGIN SELECT RAISE(ABORT, 'receipts are append-only'); END;
  CREATE TRIGGER resto_receipts_no_delete BEFORE DELETE ON resto_receipts BEGIN SELECT RAISE(ABORT, 'receipts are append-only'); END;`,
  },
  {
    name: 'resto_0007_live_events',
    sql: `CREATE TABLE resto_live_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('queue', 'bill', 'table'))
  );
  CREATE TRIGGER resto_live_bills_insert AFTER INSERT ON resto_bills BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_bills_update AFTER UPDATE ON resto_bills BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_items_insert AFTER INSERT ON resto_bill_items BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'queue'), (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_items_update AFTER UPDATE ON resto_bill_items BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'queue'), (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_payments_insert AFTER INSERT ON resto_payments BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;`,
  },
]

/**
 * Applies every migration whose name is not recorded in `_migrations`, in list order, inside one
 * transaction. Throws if the database records a migration this Worker does not know (older Worker).
 */
export function applyMigrations(storage: Storage, list: Migration[] = migrations) {
  const sql = storage.sql
  if (sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_meta'").toArray().length) {
    throw new Error('Database uses the old counter-based migrations. Delete local state (.wrangler/state) and restart.')
  }
  sql.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied = new Set(sql.exec<{ name: string }>('SELECT name FROM _migrations').toArray().map(row => row.name))
  const unknown = [...applied].filter(name => !list.some(migration => migration.name === name))
  if (unknown.length) throw new Error(`Database has migrations this Worker does not know: ${unknown.join(', ')}.`)
  const pending = list.filter(migration => !applied.has(migration.name))
  if (!pending.length) return
  storage.transactionSync(() => {
    for (const migration of pending) {
      sql.exec(migration.sql)
      sql.exec("INSERT INTO _migrations (name, applied_at) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))", migration.name)
    }
  })
}

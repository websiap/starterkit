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
  {
    // QRIS Bridge. Times are epoch milliseconds (INTEGER). Sealed columns hold AES-GCM values (src/server/crypto.ts).
    name: 'gb_0001_bridge',
    sql: `CREATE TABLE gb_merchants (
    id TEXT PRIMARY KEY CHECK(id GLOB 'm-*'),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    api_key_hash TEXT UNIQUE,
    api_key_prefix TEXT,
    api_secret_sealed TEXT,
    callback_url TEXT CHECK(callback_url IS NULL OR length(callback_url) <= 500),
    callback_secret_sealed TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX gb_merchants_created ON gb_merchants(created_at);
  -- Where payments land, one row for the whole bridge: the outlet's static QRIS payload and the GoBiz outlet whose
  -- transactions are read. Merchants (websites) only issue invoices; they all share this.
  CREATE TABLE gb_connection (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    qris_payload TEXT CHECK(qris_payload IS NULL OR length(qris_payload) <= 512),
    outlet_id TEXT,
    outlet_name TEXT,
    updated_at INTEGER NOT NULL
  );
  INSERT INTO gb_connection (id, updated_at) VALUES (1, 0);
  CREATE TABLE gb_invoices (
    id TEXT PRIMARY KEY CHECK(id GLOB 'inv-*'),
    merchant_id TEXT NOT NULL REFERENCES gb_merchants(id) ON DELETE CASCADE,
    outlet_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 64),
    base_amount INTEGER NOT NULL CHECK(base_amount > 0),
    unique_code INTEGER NOT NULL CHECK(unique_code BETWEEN 10 AND 99),
    total INTEGER NOT NULL,
    qr_payload TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'paid', 'expired', 'cancelled')),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    paid_at INTEGER,
    matched_tx_id TEXT UNIQUE
  );
  CREATE INDEX gb_invoices_pending ON gb_invoices(status, outlet_id, total);
  CREATE INDEX gb_invoices_expiry ON gb_invoices(status, expires_at);
  CREATE INDEX gb_invoices_merchant ON gb_invoices(merchant_id, created_at DESC);
  CREATE TABLE gb_callbacks (
    delivery_id TEXT PRIMARY KEY,
    merchant_id TEXT NOT NULL REFERENCES gb_merchants(id) ON DELETE CASCADE,
    invoice_id TEXT,
    event TEXT NOT NULL CHECK(event IN ('invoice.paid', 'invoice.expired', 'test.ping')),
    payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER,
    delivered_at INTEGER,
    last_status INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX gb_callbacks_due ON gb_callbacks(next_attempt_at) WHERE delivered_at IS NULL;
  CREATE INDEX gb_callbacks_merchant ON gb_callbacks(merchant_id, created_at DESC);
  CREATE TABLE gb_rate_limits (
    key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL
  );`,
  },
  {
    // The one GoBiz portal session of the bridge (id is always 1). Tokens are sealed; the password is never stored.
    // `outlets` is the JSON list [{id, name}] the account could see at login, for choosing an outlet.
    name: 'gb_0002_gobiz_sessions',
    sql: `CREATE TABLE gb_gobiz_sessions (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    email TEXT NOT NULL,
    access_token_sealed TEXT NOT NULL,
    refresh_token_sealed TEXT,
    outlets TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK(status IN ('active', 'expired')),
    last_error TEXT,
    last_polled_at INTEGER,
    connected_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  },
  {
    // A sent OTP waiting for its code. The otp_token is sealed and never leaves the server; the device id
    // is reused for the token exchange (same x-uniqueid as the request). One pending code (id is always 1).
    name: 'gb_0003_gobiz_otp',
    sql: `CREATE TABLE gb_gobiz_otp (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    phone TEXT NOT NULL,
    otp_token_sealed TEXT NOT NULL,
    device_id TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );`,
  },
  {
    // Where an invoice came from. Dashboard (manual) invoices send no callbacks and get a public pay link (/bayar/:id).
    name: 'gb_0004_invoice_source',
    sql: `ALTER TABLE gb_invoices ADD COLUMN created_via TEXT NOT NULL DEFAULT 'api' CHECK(created_via IN ('api', 'dashboard'));`,
  },
  {
    // Live updates: triggers record every change worth showing; the Durable Object sends them to open WebSockets and
    // deletes them (src/server/live.ts). Triggers, not calls in each write path, so no path can forget to notify.
    name: 'gb_0005_live_events',
    sql: `CREATE TABLE gb_live_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('invoice', 'callback', 'gobiz')),
    merchant_id TEXT, -- null for the GoBiz connection, which belongs to no merchant
    invoice_id TEXT,
    status TEXT
  );
  CREATE TRIGGER gb_live_invoice_insert AFTER INSERT ON gb_invoices BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id, status) VALUES ('invoice', NEW.merchant_id, NEW.id, NEW.status);
  END;
  CREATE TRIGGER gb_live_invoice_status AFTER UPDATE OF status ON gb_invoices WHEN NEW.status IS NOT OLD.status BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id, status) VALUES ('invoice', NEW.merchant_id, NEW.id, NEW.status);
  END;
  CREATE TRIGGER gb_live_callback_insert AFTER INSERT ON gb_callbacks BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id) VALUES ('callback', NEW.merchant_id, NEW.invoice_id);
  END;
  CREATE TRIGGER gb_live_callback_attempt AFTER UPDATE OF attempts, delivered_at ON gb_callbacks BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id) VALUES ('callback', NEW.merchant_id, NEW.invoice_id);
  END;
  CREATE TRIGGER gb_live_gobiz_insert AFTER INSERT ON gb_gobiz_sessions BEGIN
    INSERT INTO gb_live_events (kind, status) VALUES ('gobiz', NEW.status);
  END;
  CREATE TRIGGER gb_live_gobiz_change AFTER UPDATE OF status, last_error ON gb_gobiz_sessions
    WHEN NEW.status IS NOT OLD.status OR NEW.last_error IS NOT OLD.last_error BEGIN
    INSERT INTO gb_live_events (kind, status) VALUES ('gobiz', NEW.status);
  END;
  CREATE TRIGGER gb_live_gobiz_delete AFTER DELETE ON gb_gobiz_sessions BEGIN
    INSERT INTO gb_live_events (kind) VALUES ('gobiz');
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

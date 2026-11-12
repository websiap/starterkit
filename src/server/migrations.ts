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
  { name: 'infaqlink_0001_domain', sql: `CREATE TABLE links (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     url TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX idx_links_url ON links(url);
   CREATE INDEX idx_links_created ON links(created_at);

   CREATE TABLE transactions (
     id TEXT PRIMARY KEY,
     link_id TEXT REFERENCES links(id),
     target_url TEXT NOT NULL DEFAULT '',
     amount INTEGER NOT NULL CHECK (amount > 0),
     flow TEXT NOT NULL CHECK (flow IN ('qris', 'pop', 'voucher')),
     status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
     reference TEXT NOT NULL DEFAULT '',
     payment_code TEXT NOT NULL DEFAULT '',
     qr_string TEXT NOT NULL DEFAULT '',
     voucher_code TEXT,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     paid_at INTEGER,
     updated_at INTEGER NOT NULL,
     ip_masked TEXT,
     country TEXT,
     city TEXT,
     region TEXT
   );
   CREATE INDEX idx_tx_created ON transactions(created_at);
   CREATE INDEX idx_tx_status_expires ON transactions(status, expires_at);
   CREATE INDEX idx_tx_link ON transactions(link_id);
   CREATE INDEX idx_tx_reference ON transactions(reference);

   CREATE TABLE payment_events (
     id INTEGER PRIMARY KEY,
     transaction_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     source TEXT NOT NULL CHECK (source IN ('create', 'webhook', 'expiry', 'recheck', 'admin', 'import')),
     status_from TEXT,
     status_to TEXT,
     note TEXT NOT NULL DEFAULT '',
     raw TEXT
   );
   CREATE INDEX idx_events_tx ON payment_events(transaction_id, at);

   CREATE TABLE vouchers (
     code TEXT PRIMARY KEY,
     label TEXT NOT NULL DEFAULT '',
     max_uses INTEGER,
     used INTEGER NOT NULL DEFAULT 0,
     active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
     created_at INTEGER NOT NULL
   );

   CREATE TABLE gate_views (
     day TEXT NOT NULL,
     link_id TEXT NOT NULL DEFAULT '',
     views INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, link_id)
   );

   CREATE TABLE audit_log (
     id INTEGER PRIMARY KEY, at INTEGER NOT NULL, admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     event TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
   );
   CREATE INDEX idx_audit_at ON audit_log(at);` },
  { name: 'infaqlink_0002_archive', sql: `ALTER TABLE transactions ADD COLUMN archived_at INTEGER;` },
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

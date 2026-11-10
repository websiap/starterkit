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
    name: 'catatbareng_0001_expenses',
    sql: `CREATE TABLE expense_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    color TEXT NOT NULL CHECK(length(color) = 7),
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 9007199254740991)
  );
  CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9007199254740991),
    date TEXT NOT NULL CHECK(length(date) = 10),
    note TEXT NOT NULL CHECK(length(note) <= 2000),
    category_id INTEGER REFERENCES expense_categories(id),
    version INTEGER NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 9007199254740991),
    created_by INTEGER NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX expenses_date ON expenses(date DESC, id DESC);
  CREATE TABLE expense_splits (
    expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES expense_categories(id),
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9007199254740991),
    PRIMARY KEY(expense_id, category_id)
  );
  CREATE TABLE expense_operations (
    operation_id TEXT PRIMARY KEY CHECK(length(operation_id) = 36),
    account_id INTEGER NOT NULL,
    expense_id INTEGER NOT NULL,
    payload_digest TEXT NOT NULL CHECK(length(payload_digest) = 64)
  );`,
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

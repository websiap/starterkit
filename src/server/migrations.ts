import { plugins } from './plugins'

export type Migration = { name: string; sql: string }
type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Every migration lives in its feature's src/features/<name>/plugin.ts; this file only orders and applies them.
// Append only. Never rename or edit an entry once any database has applied it.

/** Every migration of this build, in the order a fresh database applies them: each plugin's, in plugin order (src/server/plugins.ts). */
export const migrations: Migration[] = plugins.all.flatMap(plugin => plugin.migrations ?? [])
const duplicate = migrations.find((migration, index) => migrations.findIndex(other => other.name === migration.name) !== index)
if (duplicate) throw new Error(`Two migrations are named "${duplicate.name}".`)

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

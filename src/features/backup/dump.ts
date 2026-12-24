/**
 * Builds a plain-SQL dump of the Durable Object database, one chunk at a time, in the format of
 * docs/backup/SPEC.md. The caller must make sure nothing writes while the generator runs (the backup
 * write lock in `Db`): rows are read through cursors that stay open across chunks.
 */

import { plugins } from '@/server/plugins'
import type { BackupMode } from './contract'

/**
 * Tables whose schema is dumped but whose rows are not (short-lived data): each plugin's `rowlessTables`
 * (auth's `auth_sessions` and `auth_attempts` first; disabled plugins too, since their tables still exist).
 */
export const ROWLESS_TABLES: readonly string[] = plugins.all.flatMap(plugin => plugin.rowlessTables ?? [])

export type DumpOptions = {
  appName: string
  username: string
  now: Date
  rowlessTables?: readonly string[]
  /** Maximum number of INSERT statements per chunk. */
  chunkRows?: number
  /**
   * A chunk also ends once it holds this many characters, so large rows (BLOBs) do not pile up in memory. It may pass
   * the limit by its last statement: a statement is never split.
   */
  chunkLength?: number
  /** `schema`: no rows except `_migrations` (default `full`). */
  mode?: BackupMode
}

type MasterRow = { type: string; name: string; tbl_name: string; sql: string }

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`
// SQLite's own tables, Cloudflare's (`_cf_*`), and the one local miniflare adds to every object (`__miniflare_do_name`).
const internal = (name: string) => name.startsWith('sqlite_') || name.startsWith('_cf_') || name.startsWith('__miniflare_')
const oneLine = (text: string) => text.replace(/[\r\n]+/g, ' ')

/**
 * SQL literal for one column, produced by SQLite itself: JavaScript numbers cannot tell 1 from 1.0
 * and lose integers above 2^53. `printf('%!.17g')` round-trips reals and keeps `.0`; it writes
 * infinities as `Inf`/`-Inf`, which `literalOf` maps to what `sqlite3 .dump` writes.
 */
const literalExpr = (column: string) =>
  `CASE typeof(${ident(column)}) WHEN 'real' THEN printf('%!.17g', ${ident(column)}) ELSE quote(${ident(column)}) END`

function literalOf(value: unknown): string {
  if (value === 'Inf') return '9e999'
  if (value === '-Inf') return '-9e999'
  return String(value)
}

/**
 * The shadow tables of virtual tables (FTS5's `<name>_data`, `_idx`, `_content`, `_docsize`, `_config`). They are
 * left out: `CREATE VIRTUAL TABLE` makes them again, and the virtual table's own rows (dumped as INSERTs into it, with
 * their rowid) rebuild its index. Dumping them too would make a restore create them twice.
 */
const shadowTables = (sql: SqlStorage) =>
  new Set(sql.exec<{ name: string }>("SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'shadow'").toArray().map(row => row.name))

/**
 * Tables (virtual ones included), indexes, triggers, views the dump covers, in `sqlite_master` order: no SQLite or
 * Cloudflare internals, no shadow tables of virtual tables.
 */
function userObjects(sql: SqlStorage): MasterRow[] {
  const shadow = shadowTables(sql)
  return sql.exec<MasterRow>('SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid')
    .toArray().filter(row => !internal(row.name) && !internal(row.tbl_name) && !shadow.has(row.name) && !shadow.has(row.tbl_name))
}

/** Every table the dump covers with its row count, for the backup page. */
export function tableSizes(sql: SqlStorage): { name: string; rows: number }[] {
  return userObjects(sql).filter(row => row.type === 'table')
    .map(row => ({ name: row.name, rows: sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${ident(row.name)}`).one().n }))
}

export function* dumpChunks(sql: SqlStorage, options: DumpOptions): Generator<string> {
  const rowless = new Set(options.rowlessTables ?? ROWLESS_TABLES)
  const chunkRows = Math.max(1, options.chunkRows ?? 500)
  const chunkLength = options.chunkLength ?? 1_000_000

  const objects = userObjects(sql)
  const tables = objects.filter(row => row.type === 'table')
  const others = objects.filter(row => row.type !== 'table')
  const migrations = tables.some(row => row.name === '_migrations')
    ? sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name) : []
  const schemaOnly = options.mode === 'schema'
  // Schema only still carries `_migrations`: without it, a loaded copy would run every migration again and fail.
  const withoutRows = (name: string) => schemaOnly ? name !== '_migrations' : rowless.has(name)
  const skipped = tables.map(row => row.name).filter(name => rowless.has(name))

  yield [
    `-- ${oneLine(options.appName)} database backup`,
    `-- Created: ${options.now.toISOString()} by ${oneLine(options.username)}`,
    `-- Migrations: ${migrations.join(', ') || '(none)'}`,
    ...(schemaOnly ? ['-- Schema only: no table rows except _migrations.'] : skipped.length ? [`-- Rows of ${skipped.join(', ')} are not included.`] : []),
    ...(schemaOnly ? [] : ['-- Contains password hashes and encrypted settings. Keep this file private.']),
    'PRAGMA foreign_keys=OFF;',
    'BEGIN TRANSACTION;',
    '',
  ].join('\n')

  for (const table of tables) {
    yield `${table.sql};\n`
    if (withoutRows(table.name)) continue
    // A virtual table's rowid is part of its data (an FTS5 row's key may be computed by the app): keep it.
    const virtual = /^CREATE\s+VIRTUAL\s+TABLE/i.test(table.sql)
    const columns = [...(virtual ? ['rowid'] : []), ...sql.exec<{ name: string }>(`PRAGMA table_info(${ident(table.name)})`).toArray().map(row => row.name)]
    const prefix = `INSERT INTO ${ident(table.name)} (${columns.map(ident).join(',')}) VALUES (`
    const cursor = sql.exec(`SELECT ${columns.map(literalExpr).join(', ')} FROM ${ident(table.name)}`).raw()
    let lines: string[] = []
    let length = 0
    for (const row of cursor) {
      const line = `${prefix}${row.map(literalOf).join(',')});\n`
      lines.push(line)
      length += line.length
      if (lines.length === chunkRows || length >= chunkLength) { yield lines.join(''); lines = []; length = 0 }
    }
    if (lines.length) yield lines.join('')
  }

  if (!schemaOnly && sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'").toArray().length) {
    const rows = [...sql.exec('SELECT quote(name), quote(seq) FROM sqlite_sequence').raw()]
      .filter(([name]) => tables.some(table => `'${table.name.replaceAll("'", "''")}'` === name))
    yield ['DELETE FROM sqlite_sequence;\n', ...rows.map(([name, seq]) => `INSERT INTO sqlite_sequence (name, seq) VALUES (${name},${seq});\n`)].join('')
  }

  if (others.length) yield others.map(row => `${row.sql};\n`).join('')
  yield 'COMMIT;\n'
}

/** `backup-<app>-<YYYYMMDD-HHmmss>.sql` (`backup-<app>-schema-…` for a schema-only dump), UTC. */
export function backupFileName(appName: string, now: Date, mode: BackupMode = 'full'): string {
  const app = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app'
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  return `backup-${app}-${mode === 'schema' ? 'schema-' : ''}${stamp}.sql`
}

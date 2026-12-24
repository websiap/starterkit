import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { migrations } from '@/server/migrations'
import { ROWLESS_TABLES, backupFileName, dumpChunks, tableSizes, type DumpOptions } from '@/features/backup/dump'
import { addAccount, bootstrapAdmin } from './helpers'

const inObject = <R>(name: string, callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => callback(state.storage))
const inMain = <R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) => inObject('main', callback)

const NOW = new Date('2026-11-13T08:15:02.123Z')
const options = (extra: Partial<DumpOptions> = {}): DumpOptions => ({ appName: 'Starter', username: 'owner', now: NOW, ...extra })

const internal = (name: string) => name.startsWith('sqlite_') || name.startsWith('_cf_') || name.startsWith('__miniflare_')

const literal = (column: string) => `CASE typeof("${column}") WHEN 'real' THEN printf('%!.17g', "${column}") ELSE quote("${column}") END`

/** Shadow tables of virtual tables (FTS5): rebuilt from the virtual table's rows, so their bytes are not compared. */
const shadowOf = (sql: SqlStorage) =>
  new Set(sql.exec<{ name: string }>("SELECT name FROM pragma_table_list WHERE type = 'shadow'").toArray().map(row => row.name))

/** Every user object in sqlite_master, sorted, as comparable rows. */
function schemaOf(sql: SqlStorage) {
  return sql.exec<{ type: string; name: string; tbl_name: string; sql: string }>(
    'SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name',
  ).toArray().filter(row => !internal(row.name))
}

/** Every row of a table as SQL literals (so 1 and 1.0 and large integers compare exactly), sorted; a virtual table's with its rowid. */
function rowsOf(sql: SqlStorage, table: string, virtual = false) {
  const columns = [...(virtual ? ['rowid'] : []), ...sql.exec<{ name: string }>(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).toArray().map(row => row.name)]
  const exprs = columns.map(column => literal(column.replaceAll('"', '""'))).join(', ')
  return [...sql.exec(`SELECT ${exprs} FROM "${table.replaceAll('"', '""')}"`).raw()].map(row => JSON.stringify(row)).sort()
}

function snapshot(sql: SqlStorage) {
  const schema = schemaOf(sql)
  const shadow = shadowOf(sql)
  const tables = schema.filter(row => row.type === 'table' && !shadow.has(row.name))
  const sequence = sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").toArray().length
    ? sql.exec('SELECT name, seq FROM sqlite_sequence ORDER BY name').toArray() : []
  return { schema, rows: Object.fromEntries(tables.map(table => [table.name, rowsOf(sql, table.name, /^CREATE\s+VIRTUAL/i.test(table.sql))])), sequence }
}

/**
 * Loads a dump the way `sqlite3` would, inside a second Durable Object. Durable Object SQLite refuses
 * BEGIN/COMMIT and PRAGMA foreign_keys, so those lines are dropped and the rest runs in one transactionSync.
 */
function load(storage: DurableObjectStorage, dump: string) {
  const body = dump.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
  storage.transactionSync(() => {
    storage.sql.exec('PRAGMA defer_foreign_keys = ON')
    storage.sql.exec(body)
  })
}

async function seed() {
  const { cookie } = await bootstrapAdmin()
  // Members through the API (every project has user admin; several drop notes). Text with quotes and
  // newlines comes from the `odd` table below.
  for (const username of ['alice', 'budi', 'citra']) expect((await addAccount(cookie, username)).ok).toBe(true)
  await inMain(storage => {
    const sql = storage.sql
    sql.exec(`INSERT INTO settings (key, value, updated_at) VALUES ('ai.openaiKey', '"v1:AAAA:BBBB"', '2026-11-13T00:00:00.000Z')`)
    sql.exec(`CREATE TABLE odd (id INTEGER PRIMARY KEY AUTOINCREMENT, a, b BLOB, c TEXT, d REAL, e INTEGER)`)
    sql.exec(`INSERT INTO odd (a, b, c, d, e) VALUES (1.0, X'00ff10', 'it''s
line2 -- not a comment; COMMIT;', 9e999, 9007199254740993)`)
    sql.exec(`INSERT INTO odd (a, b, c, d, e) VALUES (1, NULL, '', -9e999, -9007199254740993)`)
    sql.exec(`INSERT INTO odd (a, b, c, d, e) VALUES (0.1, zeroblob(0), 'émoji 🎉', 1e-300, 0)`)
    sql.exec(`INSERT INTO odd (a, b, c, d, e) VALUES ('teks', X'', NULL, 2.5, NULL)`)
    sql.exec(`DELETE FROM odd WHERE id = 4`) // AUTOINCREMENT counter (4) is now ahead of max(id)
    sql.exec(`CREATE TABLE "we""ird t" ("k ey" TEXT PRIMARY KEY, "v""al" INTEGER) WITHOUT ROWID`)
    sql.exec(`INSERT INTO "we""ird t" VALUES ('b', 2), ('a', 1)`)
    sql.exec(`CREATE VIEW user_names AS SELECT username FROM users`)
    sql.exec(`CREATE TRIGGER odd_touch AFTER UPDATE ON odd BEGIN SELECT 1; END`)
    sql.exec(`CREATE INDEX odd_c ON odd(c)`)
    // Local dev (miniflare) adds this table to every Durable Object; the Vitest pool does not.
    sql.exec(`CREATE TABLE __miniflare_do_name (name TEXT)`)
    sql.exec(`INSERT INTO __miniflare_do_name VALUES ('main')`)
  })
}

const dumpMain = (extra: Partial<DumpOptions> = {}) => inMain(storage => [...dumpChunks(storage.sql, options(extra))])

afterEach(async () => {
  await inObject('restore', storage => storage.deleteAll())
})

describe('dumpChunks', () => {
  it('round-trips into an empty database: same schema, same rows, same AUTOINCREMENT counters', async () => {
    await seed()
    const dump = (await dumpMain()).join('')
    const before = await inMain(storage => snapshot(storage.sql))
    expect(before.rows.auth_sessions!.length).toBeGreaterThan(0)

    const after = await inObject('restore', storage => {
      storage.deleteAll()
      load(storage, dump)
      return snapshot(storage.sql)
    })

    expect(after.schema).toEqual(before.schema)
    expect(after.sequence).toEqual(before.sequence)
    for (const [table, rows] of Object.entries(before.rows)) {
      expect(after.rows[table], table).toEqual(ROWLESS_TABLES.includes(table) ? [] : rows)
    }
  })

  it('dumps an FTS5 table as rows of the virtual table, without its shadow tables, and loads a working index', async () => {
    await inMain(storage => {
      storage.sql.exec("CREATE VIRTUAL TABLE search_test USING fts5(title, room UNINDEXED, tokenize = 'unicode61 remove_diacritics 2')")
      storage.sql.exec("INSERT INTO search_test (rowid, title, room) VALUES (36, 'Granit lokal untuk dapur', 4), (53, 'Café Senja', 5)")
    })
    const dump = (await dumpMain()).join('')
    expect(dump).toContain('CREATE VIRTUAL TABLE search_test USING fts5')
    expect(dump).toContain(`INSERT INTO "search_test" ("rowid","title","room") VALUES (53,'Café Senja',5);`)
    expect(dump).not.toMatch(/search_test_(data|idx|content|docsize|config)/)
    expect((await inMain(storage => tableSizes(storage.sql))).map(table => table.name)).not.toContain('search_test_data')

    const after = await inObject('restore', storage => {
      storage.deleteAll()
      load(storage, dump)
      return {
        found: storage.sql.exec("SELECT rowid AS id, title FROM search_test WHERE search_test MATCH 'cafe' OR search_test MATCH 'gran*' ORDER BY room").toArray(),
        shadow: storage.sql.exec("SELECT name FROM pragma_table_list WHERE type = 'shadow' AND name LIKE 'search_test%' ORDER BY name").toArray(),
      }
    })
    // The rowids survive: an app may compute them (Ruang Tim keys its index by item).
    expect(after.found).toEqual([{ id: 36, title: 'Granit lokal untuk dapur' }, { id: 53, title: 'Café Senja' }])
    expect(after.shadow.map(row => row.name)).toEqual(['search_test_config', 'search_test_content', 'search_test_data', 'search_test_docsize', 'search_test_idx'])
  })

  it('formats values with SQLite: exact integers, reals keep .0, infinities, blobs, quotes', async () => {
    await seed()
    const dump = (await dumpMain()).join('')
    expect(dump).toContain(`INSERT INTO "odd" ("id","a","b","c","d","e") VALUES (1,1.0,X'00FF10','it''s\nline2 -- not a comment; COMMIT;',9e999,9007199254740993);`)
    expect(dump).toContain(`VALUES (2,1,NULL,'',-9e999,-9007199254740993);`)
    expect(dump).toContain(`INSERT INTO "we""ird t" ("k ey","v""al") VALUES ('a',1);`)
  })

  it('keeps the schema of short-lived tables but not their rows', async () => {
    await seed()
    const dump = (await dumpMain()).join('')
    expect(dump).toContain('CREATE TABLE auth_sessions')
    expect(dump).toContain('CREATE INDEX auth_sessions_user')
    expect(dump).not.toContain('INSERT INTO "auth_sessions"')
    expect(dump).not.toContain('INSERT INTO "auth_attempts"')
    expect(dump).toContain('INSERT INTO "_migrations"')
    expect(dump).not.toMatch(/sqlite_autoindex|_cf_|__miniflare_/)
  })

  it('writes a header, the objects in order, and ends with COMMIT', async () => {
    await seed()
    const dump = (await dumpMain()).join('')
    const lines = dump.split('\n')
    // A project may add its own short-lived tables to ROWLESS_TABLES; they are named in table order.
    const rowless = await inMain(storage => storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY rowid")
      .toArray().map(row => row.name).filter(name => ROWLESS_TABLES.includes(name)))
    expect(rowless).toEqual(expect.arrayContaining(['auth_sessions', 'auth_attempts']))
    expect(lines.slice(0, 7)).toEqual([
      '-- Starter database backup',
      '-- Created: 2026-11-13T08:15:02.123Z by owner',
      `-- Migrations: ${migrations.map(migration => migration.name).join(', ')}`, // a project appends its own
      `-- Rows of ${rowless.join(', ')} are not included.`,
      '-- Contains password hashes and encrypted settings. Keep this file private.',
      'PRAGMA foreign_keys=OFF;',
      'BEGIN TRANSACTION;',
    ])
    expect(dump.endsWith('\nCOMMIT;\n')).toBe(true)
    const at = (text: string) => dump.indexOf(text)
    expect(at('CREATE TABLE users')).toBeLessThan(at('INSERT INTO "users"'))
    expect(at('INSERT INTO "users"')).toBeLessThan(at('CREATE TABLE auth_sessions'))
    expect(at('INSERT INTO "odd"')).toBeLessThan(at('DELETE FROM sqlite_sequence;'))
    expect(at('DELETE FROM sqlite_sequence;')).toBeLessThan(at('CREATE INDEX auth_sessions_user'))
    expect(at('CREATE INDEX odd_c')).toBeLessThan(dump.lastIndexOf('COMMIT;')) // the odd table's text also contains COMMIT;
    expect(dump).toContain('CREATE VIEW user_names')
    expect(dump).toContain('CREATE TRIGGER odd_touch')
  })

  it('closes a chunk at a size limit, so many large rows do not become one huge chunk', async () => {
    await inMain(storage => {
      storage.sql.exec('CREATE TABLE photos (id INTEGER PRIMARY KEY, bytes BLOB)')
      for (let id = 1; id <= 200; id++) storage.sql.exec('INSERT INTO photos (id, bytes) VALUES (?, zeroblob(65536))', id)
    })
    const { largest, inserts, same } = await inMain(storage => {
      const chunks = [...dumpChunks(storage.sql, options())]
      const whole = [...dumpChunks(storage.sql, options({ chunkLength: Infinity }))]
      return {
        largest: Math.max(...chunks.map(chunk => chunk.length)),
        inserts: chunks.join('').split('INSERT INTO "photos"').length - 1,
        same: chunks.join('') === whole.join(''),
      }
    })
    // The limit, plus at most the statement that reached it (64 KB is 131,072 hex characters).
    expect(largest).toBeLessThan(1_000_000 + 132_000)
    expect(inserts).toBe(200)
    expect(same).toBe(true)
  })

  it('puts at most chunkRows INSERTs in one chunk and keeps statements whole', async () => {
    await seed()
    const chunks = await dumpMain({ chunkRows: 2 })
    for (const chunk of chunks) {
      expect(chunk.match(/^INSERT INTO "/gm)?.length ?? 0).toBeLessThanOrEqual(2) // sqlite_sequence rows come as one chunk
      expect(chunk.endsWith('\n')).toBe(true)
    }
    expect(chunks.join('')).toBe((await dumpMain()).join(''))
  })

  it('keeps reading the same rows when other work runs between chunks', async () => {
    await seed()
    const text = await inMain(async storage => {
      const parts: string[] = []
      for (const chunk of dumpChunks(storage.sql, options({ chunkRows: 1 }))) {
        parts.push(chunk)
        await new Promise(resolve => setTimeout(resolve, 0))
      }
      return parts.join('')
    })
    expect(text).toBe((await dumpMain()).join(''))
  })

  it('reads the schema lazily, on the first chunk', async () => {
    const iterator = await inMain(storage => {
      const chunks = dumpChunks(storage.sql, options())
      storage.sql.exec('CREATE TABLE late (x)')
      return [...chunks].join('')
    })
    expect(iterator).toContain('CREATE TABLE late')
  })
})

describe('dumpChunks, schema only', () => {
  it('has every table, index, view and trigger but no rows except _migrations', async () => {
    await seed()
    const dump = (await dumpMain({ mode: 'schema' })).join('')
    expect(dump).toContain('-- Schema only: no table rows except _migrations.\n')
    expect(dump).not.toContain('-- Rows of ')
    expect(dump).not.toContain('Contains password hashes')
    expect(dump.match(/^INSERT INTO "(\w+)"/gm)?.every(line => line === 'INSERT INTO "_migrations"')).toBe(true)
    expect(dump).toContain('INSERT INTO "_migrations"')
    expect(dump).not.toContain('sqlite_sequence')
    expect(dump.endsWith('\nCOMMIT;\n')).toBe(true)

    const before = await inMain(storage => snapshot(storage.sql))
    const after = await inObject('restore', storage => {
      storage.deleteAll()
      load(storage, dump)
      return snapshot(storage.sql)
    })
    expect(after.schema).toEqual(before.schema)
    for (const [table, rows] of Object.entries(after.rows)) expect(rows, table).toEqual(table === '_migrations' ? before.rows._migrations : [])
  })
})

describe('backupFileName', () => {
  it('uses the app name, the mode, and the UTC time', () => {
    expect(backupFileName('Starter', NOW)).toBe('backup-starter-20261113-081502.sql')
    expect(backupFileName('Ruang CMS!', NOW)).toBe('backup-ruang-cms-20261113-081502.sql')
    expect(backupFileName('Starter', NOW, 'schema')).toBe('backup-starter-schema-20261113-081502.sql')
  })
})

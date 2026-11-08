import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations, type Migration } from '@/server/migrations'

/** Runs `callback` inside a fresh GobizBridgeDb object; its constructor has already applied `migrations`. */
function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

const recorded = (storage: DurableObjectStorage) =>
  storage.sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)
const hasTable = (storage: DurableObjectStorage, name: string) =>
  storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

describe('0003_users_created_at', () => {
  it('backfills accounts created before the column existed', async () => {
    const created = await inFreshDb(storage => {
      // Rewind to the state of a database that has applied only 0001 and 0002.
      storage.sql.exec('ALTER TABLE users DROP COLUMN created_at')
      storage.sql.exec("DELETE FROM _migrations WHERE name = '0003_users_created_at'")
      storage.sql.exec("INSERT INTO users (username, password_hash, role) VALUES ('old', 'x', 'member')")
      applyMigrations(storage)
      return storage.sql.exec<{ created_at: string }>("SELECT created_at FROM users WHERE username = 'old'").one().created_at
    })
    expect(created).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
  })
})

describe('named migrations', () => {
  it('uses unique names', () => {
    expect(new Set(migrations.map(m => m.name)).size).toBe(migrations.length)
  })

  it('applies every migration on a fresh database, in order', async () => {
    expect(await inFreshDb(recorded)).toEqual(migrations.map(m => m.name))
  })

  it('applies nothing when rerun', async () => {
    const names = await inFreshDb(storage => { applyMigrations(storage); return recorded(storage) })
    expect(names).toEqual(migrations.map(m => m.name))
  })

  it('applies an appended migration exactly once', async () => {
    const list: Migration[] = [...migrations, { name: 'test_0001_extra', sql: 'CREATE TABLE extra (a INTEGER)' }]
    const names = await inFreshDb(storage => {
      applyMigrations(storage, list)
      applyMigrations(storage, list)
      expect(hasTable(storage, 'extra')).toBe(true)
      return recorded(storage)
    })
    expect(names).toEqual(list.map(m => m.name))
  })

  it('refuses a database that records an unknown migration', async () => {
    await inFreshDb(storage => {
      expect(() => applyMigrations(storage, migrations.slice(1))).toThrow(/does not know: 0001_auth/)
    })
  })

  it('rolls back the whole batch when one migration fails', async () => {
    const list: Migration[] = [
      ...migrations,
      { name: 'test_0001_good', sql: 'CREATE TABLE good (a INTEGER)' },
      { name: 'test_0002_bad', sql: 'CREATE TABLE broken (' },
    ]
    await inFreshDb(storage => {
      expect(() => applyMigrations(storage, list)).toThrow()
      expect(hasTable(storage, 'good')).toBe(false)
      expect(recorded(storage)).toEqual(migrations.map(m => m.name))
    })
  })

  it('refuses the old counter-based schema', async () => {
    await inFreshDb(storage => {
      storage.sql.exec('CREATE TABLE _meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)')
      expect(() => applyMigrations(storage)).toThrow(/old counter-based/)
    })
  })
})

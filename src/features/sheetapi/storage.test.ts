import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { decryptSecret } from '@/features/settings/crypto'
import { sha256Hex } from '@/features/mcp/tokens'
import { database } from '@/server/db'
import { googleSetting } from './settings'
import { bootstrapAdmin } from '../../../tests/helpers'

const connection = {
  revision: 'test-revision',
  credentials: { client_email: 'sheets@example.test', project_id: 'project', private_key: 'test private key' },
}

describe('SheetAPI storage', () => {
  it('encrypts the entire singleton credential and treats damaged ciphertext as unconfigured', async () => {
    const db = database(env)
    const { user } = await bootstrapAdmin()
    expect(await db.sheetapiSaveGoogle(connection, user.id)).toEqual({ email: connection.credentials.client_email })
    const stored = await runInDurableObject(db, (_, state) => state.storage.sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', googleSetting).one().value)
    expect(stored).not.toContain(connection.credentials.client_email)
    expect(stored).not.toContain(connection.credentials.private_key)
    expect(JSON.parse((await decryptSecret(env.SETTINGS_KEY, googleSetting, JSON.parse(stored)))!)).toEqual(connection)
    await runInDurableObject(db, (_, state) => {
      state.storage.sql.exec('UPDATE settings SET value = ? WHERE key = ?', JSON.stringify('bad ciphertext'), googleSetting)
    })
    expect(await db.sheetapiGoogleStatus()).toEqual({ email: null })
  })

  it('stores only API key hashes, prunes old usage, and deletes usage with its API', async () => {
    const db = database(env)
    const { user } = await bootstrapAdmin()
    await db.sheetapiSaveGoogle(connection, user.id)
    const result = await db.sheetapiCreateApi('sheet-1', 'Orders', connection.revision)
    if (!('api' in result) || !result.api) throw new Error('Could not create keyed API')
    const { api, key } = result
    const rows = await runInDurableObject(db, (_, state) => ({
      tables: state.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'sheetapi_%' ORDER BY name").toArray().map(row => row.name),
      api: state.storage.sql.exec('SELECT * FROM sheetapi_apis').one(),
    }))
    expect(rows.tables).toEqual(['sheetapi_apis', 'sheetapi_usage_daily'])
    expect(rows.api.key_hash).toBe(await sha256Hex(key))
    expect(Object.values(rows.api)).not.toContain(key)
    await runInDurableObject(db, (_, state) => {
      state.storage.sql.exec('INSERT INTO sheetapi_usage_daily VALUES (?, ?, 10)', api.id, '2000-01-01')
    })
    const today = new Date().toISOString().slice(0, 10)
    await db.sheetapiRecordUsage(api.id, today)
    const counts = () => runInDurableObject(db, (_, state) => state.storage.sql.exec('SELECT day_utc, request_count FROM sheetapi_usage_daily').toArray())
    expect(await counts()).toEqual([{ day_utc: today, request_count: 1 }])
    expect(await db.sheetapiDeleteApi(api.id)).toBe(true)
    expect(await counts()).toEqual([])
  })
})

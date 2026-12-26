import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { defineSettings } from '@/features/settings/define'
import { buildRegistry } from '@/features/settings/registry'
import { adminSettings, getSecret, publicSettings, readSetting, saveSettings } from '@/features/settings/server'
import { database, lockOf } from '@/server/db'
import { SIGNUP_EDITABLE, accountSession, bootstrapAdmin, loginName } from '../../../tests/helpers'

const modules = {
  '/f/site.ts': { default: defineSettings({
    sections: [{ id: 'site', title: 'Situs', order: 0 }],
    settings: {
      'site.title': { section: 'site', type: 'text', label: 'Judul', default: 'Starter', required: true, maxLength: 20, public: true },
      'site.secretNote': { section: 'site', type: 'text', label: 'Catatan', default: 'rahasia' },
      'site.internal': { section: 'site', type: 'number', label: 'Internal', default: 1, hidden: true, public: true },
    },
  }) },
  '/f/auth.ts': { default: defineSettings({
    sections: [{ id: 'auth', title: 'Akun', order: 100 }],
    settings: {
      'auth.publicSignup': { section: 'auth', type: 'boolean', label: 'Pendaftaran', default: false, public: true },
      'auth.minLength': { section: 'auth', type: 'number', label: 'Panjang', default: 12, min: 8, integer: true },
      'auth.mode': { section: 'auth', type: 'select', label: 'Mode', default: 'a', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    },
  }) },
  '/f/ai.ts': { default: defineSettings({
    sections: [{ id: 'ai', title: 'AI', order: 200 }],
    settings: { 'ai.openaiKey': { section: 'ai', type: 'secret', label: 'API key', env: 'OPENAI_KEY_FOR_TEST' } },
  }) },
}
const fake = buildRegistry(modules)

const inMain = <R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage))
const tokenOf = (cookie: string) => cookie.split('=')[1]!

const memberToken = async (admin: string) => tokenOf(await accountSession(admin, 'alice'))

async function admin() {
  const { cookie, user } = await bootstrapAdmin()
  return { token: tokenOf(cookie), cookie, user }
}

const save = (token: string | null, section: string, changes: unknown) => inMain(storage => saveSettings(storage, env, token, section, changes, fake))
const read = (key: string) => inMain(storage => readSetting(storage.sql, fake, key))
const rawRows = () => inMain(storage => storage.sql.exec<{ key: string; value: string }>('SELECT key, value FROM settings ORDER BY key').toArray())

describe('migration 0004_settings', () => {
  it('creates the table and nulls updated_by when the user is deleted', async () => {
    await admin()
    const updatedBy = await inMain(storage => {
      storage.sql.exec("INSERT INTO users (username, password_hash, role) VALUES ('temp', 'x', 'member')")
      const id = storage.sql.exec<{ id: number }>("SELECT id FROM users WHERE username = 'temp'").one().id
      storage.sql.exec("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"x\"', 'now', ?)", id)
      storage.sql.exec('DELETE FROM users WHERE id = ?', id)
      return storage.sql.exec<{ updated_by: number | null }>("SELECT updated_by FROM settings WHERE key = 'site.title'").one().updated_by
    })
    expect(updatedBy).toBeNull()
  })
})

describe('reading', () => {
  it('returns the default while no row exists', async () => {
    expect(await read('site.title')).toBe('Starter')
    expect(await read('auth.publicSignup')).toBe(false)
  })

  it('returns the stored value', async () => {
    const { token } = await admin()
    await save(token, 'auth', { 'auth.minLength': 20 })
    expect(await read('auth.minLength')).toBe(20)
  })

  it('ignores a row for a key that is no longer registered, and leaves it in place', async () => {
    await admin()
    await inMain(storage => storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('old.removed', '1', 'now')"))
    expect(await read('site.title')).toBe('Starter')
    expect(await rawRows()).toEqual([{ key: 'old.removed', value: '1' }])
  })

  it('falls back to the default when the stored value is invalid or not JSON', async () => {
    await admin()
    await inMain(storage => {
      storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.mode', '\"removed-option\"', 'now')")
      storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.minLength', 'not json', 'now')")
      storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('site.title', '\"\"', 'now')")
    })
    expect(await read('auth.mode')).toBe('a')
    expect(await read('auth.minLength')).toBe(12)
    expect(await read('site.title')).toBe('Starter')
  })

  it('throws for an unregistered key and for a secret', async () => {
    await expect(read('nope.nothing')).rejects.toThrow(/nope\.nothing/)
    await expect(read('ai.openaiKey')).rejects.toThrow(/secret/i)
  })
})

describe('a setting the project hides', () => {
  const hiding = buildRegistry(modules, { 'auth.publicSignup': { hidden: true }, 'ai.openaiKey': { hidden: true } })
  const row = (key: string, value: unknown) => inMain(storage => { storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 'now')", key, JSON.stringify(value)) })

  it('ignores a value saved before, while one its declaration hides still reads what is stored', async () => {
    const { token } = await admin()
    await save(token, 'auth', { 'auth.publicSignup': true })
    await row('site.internal', 7)
    const values = () => inMain(storage => [readSetting(storage.sql, hiding, 'auth.publicSignup'), publicSettings(storage.sql, hiding)['auth.publicSignup'], readSetting(storage.sql, hiding, 'site.internal'), publicSettings(storage.sql, hiding)['site.internal']])
    expect(await values()).toEqual([false, false, 7, 7])
    expect(await read('auth.publicSignup')).toBe(true)
    expect(await inMain(storage => saveSettings(storage, env, token, 'auth', { 'auth.publicSignup': true }, hiding))).toMatchObject({ status: 422 })
    expect(await inMain(storage => adminSettings(storage, env, token, hiding))).not.toHaveProperty(['settings', 'auth.publicSignup'])
  })

  it('reads a hidden secret from the environment only', async () => {
    await row('ai.openaiKey', 'ciphertext')
    expect(await inMain(storage => getSecret(storage, env, 'ai.openaiKey', hiding))).toBeNull()
    expect(await inMain(storage => getSecret(storage, { OPENAI_KEY_FOR_TEST: 'dari-env' }, 'ai.openaiKey', hiding))).toBe('dari-env')
  })
})

describe('saveSettings', () => {
  it('saves valid changes, trims text, and records who and when', async () => {
    const { token, user } = await admin()
    const result = await save(token, 'site', { 'site.title': '  Ruang  ' })
    expect(result).toMatchObject({ settings: { 'site.title': { value: 'Ruang', isDefault: false, updated_by: loginName('owner') } } })
    expect(await read('site.title')).toBe('Ruang')
    const row = await inMain(storage => storage.sql.exec<{ updated_at: string; updated_by: number }>("SELECT updated_at, updated_by FROM settings WHERE key = 'site.title'").one())
    expect(row.updated_by).toBe(user.id)
    expect(row.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
  })

  it('overwrites an existing row (last write wins)', async () => {
    const { token } = await admin()
    await save(token, 'site', { 'site.title': 'Satu' })
    await save(token, 'site', { 'site.title': 'Dua' })
    expect(await read('site.title')).toBe('Dua')
    expect(await rawRows()).toHaveLength(1)
  })

  it('writes nothing when any field is invalid, and reports every error by key', async () => {
    const { token } = await admin()
    const result = await save(token, 'auth', { 'auth.publicSignup': true, 'auth.minLength': 3, 'auth.mode': 'zzz' })
    expect(result).toMatchObject({ status: 422, errors: { 'auth.minLength': expect.any(String), 'auth.mode': expect.any(String) } })
    expect(Object.keys((result as { errors: object }).errors).sort()).toEqual(['auth.minLength', 'auth.mode'])
    expect(await rawRows()).toEqual([])
  })

  it('rejects a key from another section, an unknown key, and a hidden key', async () => {
    const { token } = await admin()
    const result = await save(token, 'auth', { 'site.title': 'Lain', 'ghost.key': 1, 'auth.minLength': 9 })
    expect(result).toMatchObject({ status: 422, errors: { 'site.title': expect.any(String), 'ghost.key': expect.any(String) } })
    expect(await rawRows()).toEqual([])
    const hidden = await save(token, 'site', { 'site.internal': 5 })
    expect(hidden).toMatchObject({ status: 422, errors: { 'site.internal': expect.any(String) } })
  })

  it('answers 404 for an unknown section', async () => {
    const { token } = await admin()
    expect(await save(token, 'nowhere', {})).toMatchObject({ status: 404 })
  })

  it('answers 400 when changes is not an object', async () => {
    const { token } = await admin()
    for (const bad of [null, 'x', 5, ['a'], undefined]) expect(await save(token, 'site', bad)).toMatchObject({ status: 400 })
  })

  it('resets a key to its default by deleting the row when the change is null', async () => {
    const { token } = await admin()
    await save(token, 'site', { 'site.title': 'Ruang', 'site.secretNote': 'x' })
    const result = await save(token, 'site', { 'site.title': null })
    expect(result).toMatchObject({ settings: { 'site.title': { value: 'Starter', isDefault: true, updated_at: null, updated_by: null } } })
    expect((await rawRows()).map(row => row.key)).toEqual(['site.secretNote'])
  })

  it('refuses members, anonymous callers, and a bad token', async () => {
    const { cookie } = await admin()
    const member = await memberToken(cookie)
    expect(await save(member, 'site', { 'site.title': 'X' })).toMatchObject({ status: 403 })
    expect(await save(null, 'site', { 'site.title': 'X' })).toMatchObject({ status: 401 })
    expect(await save('f'.repeat(64), 'site', { 'site.title': 'X' })).toMatchObject({ status: 401 })
    expect(await rawRows()).toEqual([])
  })
})

describe('adminSettings', () => {
  it('lists every visible setting with its value and source, and omits hidden ones', async () => {
    const { token } = await admin()
    await save(token, 'auth', { 'auth.minLength': 15 })
    const result = await inMain(storage => adminSettings(storage, env, token, fake))
    if ('error' in result) throw new Error(result.error)
    expect(Object.keys(result.settings).sort()).toEqual(['ai.openaiKey', 'auth.minLength', 'auth.mode', 'auth.publicSignup', 'site.secretNote', 'site.title'])
    expect(result.settings['ai.openaiKey']).toMatchObject({ secret: true, configured: false })
    expect(result.settings['auth.minLength']).toMatchObject({ value: 15, isDefault: false, updated_by: loginName('owner') })
    expect(result.settings['auth.mode']).toEqual({ value: 'a', isDefault: true, updated_at: null, updated_by: null })
  })

  it('refuses members and anonymous callers', async () => {
    const { cookie } = await admin()
    const member = await memberToken(cookie)
    expect(await inMain(storage => adminSettings(storage, env, member, fake))).toMatchObject({ status: 403 })
    expect(await inMain(storage => adminSettings(storage, env, null, fake))).toMatchObject({ status: 401 })
  })
})

describe('publicSettings', () => {
  it('returns only public settings (hidden ones included) with their current values', async () => {
    const { token } = await admin()
    await save(token, 'site', { 'site.title': 'Ruang', 'site.secretNote': 'jangan bocor' })
    const result = await inMain(storage => publicSettings(storage.sql, fake))
    expect(result).toEqual({ 'site.title': 'Ruang', 'site.internal': 1, 'auth.publicSignup': false })
    expect(JSON.stringify(result)).not.toContain('jangan bocor')
  })
})

describe('Db RPC', () => {
  it('exposes the settings operations on the real registry', async () => {
    const { token } = await admin()
    const db = database(env)
    const listing = await db.adminSettings(token)
    // A project adds its own settings and may hide one of the starter's, so check for the starter's it shows, not for an exact list.
    expect(Object.keys((listing as unknown as { settings: object }).settings)).toEqual(expect.arrayContaining(SIGNUP_EDITABLE ? ['auth.publicSignup', 'site.title'] : ['site.title']))
    expect(await db.saveSettings(token, 'nowhere', {})).toMatchObject({ status: 404 })
    expect(await db.publicSettings()).toMatchObject({ 'site.title': APP_NAME, 'auth.publicSignup': false })
    expect(await db.saveSettings(token, 'site', { 'site.title': 'Baru' })).not.toHaveProperty('status')
    expect(await db.publicSettings()).toMatchObject({ 'site.title': 'Baru' })
    expect(await db.adminSettings(null)).toMatchObject({ status: 401 })
  })

  it('refreshes publicSettings after any write, also one that writes the settings table with its own SQL', async () => {
    const db = database(env)
    expect(await db.publicSettings()).toMatchObject({ 'site.title': APP_NAME }) // now cached
    // A project plugin may save its own setting with plain SQL instead of saveSettings; every write runs in the lock.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (instance, state) => lockOf(instance).write(() => {
      state.storage.sql.exec(`INSERT INTO settings (key, value, updated_at) VALUES ('site.title', ?, '')
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify('Langsung'))
    }))
    expect(await db.publicSettings()).toMatchObject({ 'site.title': 'Langsung' })
  })
})

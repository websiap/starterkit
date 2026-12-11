import { runInDurableObject } from 'cloudflare:test'
import { env as workerEnv } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { defineSettings } from '@/features/settings/define'
import { buildRegistry } from '@/features/settings/registry'
import { adminSettings, getSecret, publicSettings, saveSettings } from '@/features/settings/server'
import { bootstrapAdmin, loginName } from '../../../tests/helpers'

const KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'
const OTHER_KEY = 'ff'.repeat(32)
const PLAIN = 'sk-ant-PLAINTEXT-123'

const registry = buildRegistry({
  '/f/ai.ts': { default: defineSettings({
    sections: [{ id: 'ai', title: 'AI', order: 100 }],
    settings: {
      'ai.openaiKey': { section: 'ai', type: 'secret', label: 'OpenAI', env: 'OPENAI_API_KEY' },
      'ai.anthropicKey': { section: 'ai', type: 'secret', label: 'Anthropic' },
      'ai.model': { section: 'ai', type: 'text', label: 'Model', default: 'gpt', public: true },
    },
  }) },
})

const envOf = (extra: Record<string, unknown> = {}) => ({ SETTINGS_KEY: KEY, ...extra })
const inMain = <R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(workerEnv.DB.get(workerEnv.DB.idFromName('main')), (_, state) => callback(state.storage))

async function admin() {
  const { cookie } = await bootstrapAdmin()
  return cookie.split('=')[1]!
}

const save = (env: object, token: string, changes: unknown) => inMain(storage => saveSettings(storage, env, token, 'ai', changes, registry))
const secret = (env: object, key: string) => inMain(storage => getSecret(storage, env, key, registry))
const list = (env: object, token: string) => inMain(storage => adminSettings(storage, env, token, registry))
const rows = () => inMain(storage => storage.sql.exec<{ key: string; value: string }>('SELECT key, value FROM settings ORDER BY key').toArray())

describe('saving and reading a secret', () => {
  it('stores it encrypted and getSecret returns the plaintext', async () => {
    const token = await admin()
    const result = await save(envOf(), token, { 'ai.anthropicKey': PLAIN })
    expect(result).toMatchObject({ settings: { 'ai.anthropicKey': { secret: true, configured: true, source: 'db', updated_by: loginName('owner') } } })
    expect(JSON.stringify(result)).not.toContain('PLAINTEXT')
    expect(await secret(envOf(), 'ai.anthropicKey')).toBe(PLAIN)
    const [row] = await rows()
    expect(row!.value).not.toContain('PLAINTEXT')
    expect(JSON.parse(row!.value)).toMatch(/^v1:/)
  })

  it('replaces the previous value with a new ciphertext', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.anthropicKey': 'first' })
    const first = (await rows())[0]!.value
    await save(envOf(), token, { 'ai.anthropicKey': 'second' })
    expect((await rows())[0]!.value).not.toBe(first)
    expect(await secret(envOf(), 'ai.anthropicKey')).toBe('second')
  })

  it('deletes it when the change is null', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.anthropicKey': PLAIN })
    const result = await save(envOf(), token, { 'ai.anthropicKey': null })
    expect(result).toMatchObject({ settings: { 'ai.anthropicKey': { configured: false, source: null } } })
    expect(await rows()).toEqual([])
    expect(await secret(envOf(), 'ai.anthropicKey')).toBeNull()
  })

  it('rejects an empty secret and saves nothing from a mixed request', async () => {
    const token = await admin()
    expect(await save(envOf(), token, { 'ai.anthropicKey': '  ' })).toMatchObject({ status: 422 })
    const mixed = await save(envOf(), token, { 'ai.anthropicKey': PLAIN, 'ai.model': 5 })
    expect(mixed).toMatchObject({ status: 422, errors: { 'ai.model': expect.any(String) } })
    expect(Object.keys((mixed as { errors: object }).errors)).toEqual(['ai.model'])
    expect(await rows()).toEqual([])
  })

  it('getSecret answers null when nothing is saved, and refuses other kinds of keys', async () => {
    await admin()
    expect(await secret(envOf(), 'ai.anthropicKey')).toBeNull()
    await expect(secret(envOf(), 'ai.model')).rejects.toThrow(/not a secret/i)
    await expect(secret(envOf(), 'ai.ghost')).rejects.toThrow(/ai\.ghost/)
  })
})

describe('encryption binding and keys', () => {
  it('does not decrypt a ciphertext copied onto another key', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.anthropicKey': PLAIN })
    await inMain(storage => storage.sql.exec("INSERT INTO settings (key, value, updated_at) SELECT 'ai.openaiKey', value, updated_at FROM settings WHERE key = 'ai.anthropicKey'"))
    expect(await secret(envOf(), 'ai.openaiKey')).toBeNull()
  })

  it('answers null and lists it as not configured when SETTINGS_KEY changed', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.anthropicKey': PLAIN })
    const other = { SETTINGS_KEY: OTHER_KEY }
    expect(await secret(other, 'ai.anthropicKey')).toBeNull()
    const result = await list(other, token)
    expect(result).toMatchObject({ settings: { 'ai.anthropicKey': { secret: true, configured: false, source: null, unavailable: false } } })
  })

  it('fails closed when SETTINGS_KEY is missing or malformed, but plain settings keep working', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.anthropicKey': PLAIN })
    for (const broken of [{}, { SETTINGS_KEY: '' }, { SETTINGS_KEY: 'short' }]) {
      await expect(secret(broken, 'ai.anthropicKey')).rejects.toThrow(/SETTINGS_KEY/)
      const blocked = await save(broken, token, { 'ai.anthropicKey': 'new', 'ai.model': 'claude' })
      expect(blocked).toMatchObject({ status: 422, errors: { 'ai.anthropicKey': expect.stringMatching(/SETTINGS_KEY/) } })
      expect(await list(broken, token)).toMatchObject({ settings: { 'ai.anthropicKey': { configured: false, unavailable: true }, 'ai.model': { value: 'gpt' } } })
      expect(await save(broken, token, { 'ai.model': 'claude' })).toMatchObject({ settings: { 'ai.model': { value: 'claude' } } })
      await save(broken, token, { 'ai.model': null })
    }
    expect(await secret(envOf(), 'ai.anthropicKey')).toBe(PLAIN)
  })

  it('answers null without needing the key when no secret is saved', async () => {
    await admin()
    expect(await secret({}, 'ai.anthropicKey')).toBeNull()
  })
})

describe('environment lock', () => {
  const locked = envOf({ OPENAI_API_KEY: 'sk-from-env' })

  it('makes the environment value win over a saved one', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.openaiKey': 'sk-saved' })
    expect(await secret(envOf(), 'ai.openaiKey')).toBe('sk-saved')
    expect(await secret(locked, 'ai.openaiKey')).toBe('sk-from-env')
  })

  it('works even without SETTINGS_KEY', async () => {
    await admin()
    expect(await secret({ OPENAI_API_KEY: 'sk-from-env' }, 'ai.openaiKey')).toBe('sk-from-env')
  })

  it('treats an empty environment variable as not set', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.openaiKey': 'sk-saved' })
    expect(await secret(envOf({ OPENAI_API_KEY: '' }), 'ai.openaiKey')).toBe('sk-saved')
  })

  it('rejects saving and deleting a locked secret, and lists it as coming from the environment', async () => {
    const token = await admin()
    for (const change of ['sk-new', null]) {
      expect(await save(locked, token, { 'ai.openaiKey': change })).toMatchObject({ status: 422, errors: { 'ai.openaiKey': expect.any(String) } })
    }
    expect(await rows()).toEqual([])
    const result = await list(locked, token)
    expect(result).toMatchObject({ settings: { 'ai.openaiKey': { secret: true, configured: true, source: 'env' } } })
    expect(JSON.stringify(result)).not.toContain('sk-from-env')
  })
})

describe('no leaks', () => {
  it('never puts a secret value in the admin listing or the public settings', async () => {
    const token = await admin()
    await save(envOf(), token, { 'ai.anthropicKey': PLAIN, 'ai.model': 'claude' })
    const listing = JSON.stringify(await list(envOf({ OPENAI_API_KEY: 'sk-from-env' }), token))
    for (const text of [PLAIN, 'PLAINTEXT', 'sk-from-env']) expect(listing).not.toContain(text)
    const publicValues = await inMain(storage => publicSettings(storage.sql, registry))
    expect(publicValues).toEqual({ 'ai.model': 'claude' })
  })
})

describe('clearOn', () => {
  const smtp = buildRegistry({
    '/f/smtp.ts': { default: defineSettings({
      sections: [{ id: 'smtp', title: 'SMTP', order: 100 }],
      settings: {
        'smtp.host': { section: 'smtp', type: 'text', label: 'Host', default: 'mail.example.test' },
        'smtp.user': { section: 'smtp', type: 'text', label: 'User', default: '' },
        'smtp.port': { section: 'smtp', type: 'number', label: 'Port', default: 465 },
        'smtp.password': { section: 'smtp', type: 'secret', label: 'Password', clearOn: ['smtp.host', 'smtp.user'] },
      },
    }) },
  })
  const saveSmtp = (token: string, changes: unknown) => inMain(storage => saveSettings(storage, envOf(), token, 'smtp', changes, smtp))
  const password = () => inMain(storage => getSecret(storage, envOf(), 'smtp.password', smtp))

  async function configured() {
    const token = await admin()
    await saveSmtp(token, { 'smtp.host': 'smtp.one.test', 'smtp.user': 'me', 'smtp.password': 'hunter2' })
    return token
  }

  it('deletes the secret when a setting it belongs to changes', async () => {
    const token = await configured()
    const result = await saveSmtp(token, { 'smtp.host': 'smtp.two.test' })
    expect(result).toMatchObject({ settings: { 'smtp.password': { configured: false }, 'smtp.host': { value: 'smtp.two.test' } } })
    expect(await password()).toBeNull()
  })

  it('counts a reset to the default as a change', async () => {
    const token = await configured()
    await saveSmtp(token, { 'smtp.host': null })
    expect(await password()).toBeNull()
  })

  it('keeps the secret when the value stays the same or another setting changes', async () => {
    const token = await configured()
    await saveSmtp(token, { 'smtp.host': 'smtp.one.test', 'smtp.port': 587 })
    expect(await password()).toBe('hunter2')
  })

  it('keeps a new secret saved with the change', async () => {
    const token = await configured()
    await saveSmtp(token, { 'smtp.user': 'you', 'smtp.password': 'new-one' })
    expect(await password()).toBe('new-one')
  })

  it('refuses a clearOn key that is not another plain setting', () => {
    const declare = (clearOn: string[]) => () => buildRegistry({
      '/f/x.ts': { default: defineSettings({
        sections: [{ id: 'x', title: 'X', order: 1 }],
        settings: { 'x.secret': { section: 'x', type: 'secret', label: 'S', clearOn: clearOn as `${string}.${string}`[] } },
      }) },
    })
    expect(declare(['x.missing'])).toThrow(/clearOn "x.missing"/)
    expect(declare(['x.secret'])).toThrow(/clearOn "x.secret"/)
  })
})

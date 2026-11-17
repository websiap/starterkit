import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { aiConfig } from '@/features/ai/server'
import type { SettingsMap } from '@/features/settings/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const KEY = 'sk-test-SECRET-12345'
const inMain = <R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage))
const save = (cookie: string, changes: Record<string, unknown>) => call('/api/admin/settings/ai', { method: 'PUT', cookie, body: { changes } })
const config = (extraEnv: Record<string, unknown> = {}) => inMain(storage => aiConfig(storage, { SETTINGS_KEY: env.SETTINGS_KEY, ...extraEnv }))

async function member(admin: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'bob', password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'Permanent-member-123!' } }))
}

describe('AI settings', () => {
  it('start without an endpoint or a key: the admin names the provider', async () => {
    expect(await config()).toEqual({
      baseUrl: '', model: 'cx/gpt-6-luna', apiKey: null, maxTokens: 16_000, contextWindow: 272_000, maxRetries: 3,
    })
  })

  it('leave the endpoint empty when only a key was saved, which the chat treats as not configured', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await save(cookie, { 'ai.apiKey': KEY })).status).toBe(200)
    expect(await config()).toMatchObject({ baseUrl: '', apiKey: KEY })
  })

  it('are saved from /admin/settings and read back by aiConfig, with the key decrypted and a trailing slash removed', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await save(cookie, { 'ai.baseUrl': 'https://api.example.com/v1/', 'ai.model': 'gpt-x', 'ai.apiKey': KEY, 'ai.maxTokens': 4000, 'ai.contextWindow': 128_000, 'ai.maxRetries': 1 })
    expect(saved.status).toBe(200)
    expect(await config()).toEqual({ baseUrl: 'https://api.example.com/v1', model: 'gpt-x', apiKey: KEY, maxTokens: 4000, contextWindow: 128_000, maxRetries: 1 })
  })

  it('let the environment variable AI_API_KEY win over a saved key', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, { 'ai.apiKey': KEY })
    expect((await config({ AI_API_KEY: 'sk-from-env' })).apiKey).toBe('sk-from-env')
    expect((await config()).apiKey).toBe(KEY)
  })

  it("show the key as not configured until one is saved", async () => {
    const { cookie } = await bootstrapAdmin()
    const listing = await (await call('/api/admin/settings', { cookie })).json<{ settings: SettingsMap }>()
    expect(listing.settings['ai.apiKey']).toMatchObject({ secret: true, configured: false, source: null })
  })

  it('reject a bad URL, a bad number, and an empty model, and save nothing from that request', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const changes of [
      { 'ai.baseUrl': 'not a url' }, { 'ai.baseUrl': 'ftp://files.example.com' },
      { 'ai.maxRetries': 6 }, { 'ai.maxRetries': 1.5 }, { 'ai.maxTokens': 10 }, { 'ai.contextWindow': 'big' }, { 'ai.model': '  ' },
    ]) expect((await save(cookie, { 'ai.apiKey': KEY, ...changes })).status, JSON.stringify(changes)).toBe(422)
    expect((await config()).apiKey).toBeNull()
  })

  it('accept http for a local endpoint', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await save(cookie, { 'ai.baseUrl': 'http://localhost:11434/v1' })).status).toBe(200)
    expect((await config()).baseUrl).toBe('http://localhost:11434/v1')
  })

  it('never put the key in a response', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await save(cookie, { 'ai.apiKey': KEY })
    expect(await saved.clone().text()).not.toContain('SECRET-12345')
    expect(await (await call('/api/admin/settings', { cookie })).text()).not.toContain('SECRET-12345')
    expect(await (await call('/api/auth/settings')).text()).not.toContain('SECRET-12345')
  })

  it('can be changed by an admin only', async () => {
    const { cookie } = await bootstrapAdmin()
    const bob = await member(cookie)
    expect((await save(bob, { 'ai.model': 'x' })).status).toBe(403)
    expect((await call('/api/admin/settings/ai', { method: 'PUT', body: { changes: {} } })).status).toBe(401)
  })

  it('make aiConfig fail with a readable message when a saved key cannot be decrypted because SETTINGS_KEY is missing', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, { 'ai.apiKey': KEY })
    await expect(inMain(storage => aiConfig(storage, {}))).rejects.toThrow(/SETTINGS_KEY/)
  })
})

describe('chat without an API key', () => {
  it('tells the user the AI is not configured instead of calling the provider', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/chat', { method: 'POST', cookie, body: { text: 'Halo', fileIds: [], timeZone: 'Asia/Jakarta' } })
    expect(response.status).toBe(200)
    const body = await response.text()
    expect(body).toContain('"type":"error"')
    expect(body).toMatch(/AI belum dikonfigurasi/)
  })
})

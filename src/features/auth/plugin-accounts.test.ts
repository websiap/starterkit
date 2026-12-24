import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { NO_PASSWORD, addSession, hashPassword, insertAccount, loginValue, sessionHash } from '@/features/auth/server'
import { APP_NAME } from '@/app.config'
import { bootstrapAdmin, call, loginName } from '../../../tests/helpers'

// A plugin that creates an account and signs it in within one transaction (a project's own signup form, or a login by a
// code: then there is no password).
const signUp = (name: string, password: string | null) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const [hash, tokenHash] = await Promise.all([password === null ? NO_PASSWORD : hashPassword(password, env.AUTH_PEPPER), sessionHash(token)])
  return state.storage.transactionSync(() => {
    const created = insertAccount(state.storage.sql, loginValue(loginName(name))!, hash, 'member', false)
    if ('error' in created) return created
    addSession(state.storage.sql, created.user.id, tokenHash!)
    return { user: created.user, token }
  })
})

const sessionOf = (token: string) => `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_session=${token}`

describe('accounts created by a plugin', () => {
  it('can be signed in at once, without a forced password change', async () => {
    await bootstrapAdmin()
    const result = await signUp('pendaftar', 'Own-password-123!')
    if ('error' in result) throw new Error(result.error)
    expect(result.user.must_change_password).toBe(false)
    const session = await call('/api/auth/me', { cookie: sessionOf(result.token) })
    expect((await session.json<{ user: { username: string; must_change_password: boolean } | null }>()).user).toMatchObject({ username: loginName('pendaftar'), must_change_password: false })
  })

  it('still must change the password by default', async () => {
    await bootstrapAdmin()
    const created = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
      const hash = await hashPassword('Temporary-pass-123!', env.AUTH_PEPPER)
      return state.storage.transactionSync(() => insertAccount(state.storage.sql, loginValue(loginName('staf'))!, hash, 'member'))
    })
    expect('user' in created && created.user.must_change_password).toBe(true)
  })

  it('may be members without a password in Google-only mode, not members with one', async () => {
    await bootstrapAdmin()
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.loginMode', '\"google-only\"', '')")
    })
    expect(await signUp('sandi', 'Own-password-123!')).toMatchObject({ status: 403 })
    const result = await signUp('kode', null)
    if ('error' in result) throw new Error(result.error)
    const session = await call('/api/auth/me', { cookie: sessionOf(result.token) })
    expect((await session.json<{ user: object | null }>()).user).toMatchObject({ id: result.user.id, username: loginName('kode'), role: 'member', has_password: false, must_change_password: false })
    const accounts = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec('SELECT 1 FROM users').toArray().length)
    expect(accounts).toBe(2)
  })
})

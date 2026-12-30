import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { PASSWORD_ITERATIONS, emailValue, hashPassword, verifyPassword } from '@/features/auth/server'
import { PASSWORD, STARTER_ACCOUNTS, bootstrapAdmin, call, loginName } from '../../../tests/helpers'

const PEPPER = env.AUTH_PEPPER
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')

/** Independent implementation of the stored format, to pin the algorithm: PBKDF2(HMAC(pepper, password)). */
async function legacyHash(password: string, iterations: number) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const pepperKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.sign('HMAC', pepperKey, new TextEncoder().encode(password)), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256)
  return `pbkdf2-sha256$${iterations}$${hex(salt.buffer)}$${hex(bits)}`
}

const main = () => env.DB.get(env.DB.idFromName('main'))
const storedHash = () => runInDurableObject(main(), (_, state) =>
  state.storage.sql.exec<{ password_hash: string }>('SELECT password_hash FROM users').one().password_hash)

describe('password hashing', () => {
  it('stays within the Cloudflare Workers PBKDF2 limit', () => {
    expect(PASSWORD_ITERATIONS).toBeLessThanOrEqual(100_000)
  })

  it('stores algorithm, iterations, salt, and hash', async () => {
    const stored = await hashPassword(PASSWORD, PEPPER)
    expect(stored).toMatch(new RegExp(`^pbkdf2-sha256\\$${PASSWORD_ITERATIONS}\\$[a-f0-9]{32}\\$[a-f0-9]{64}$`))
    expect(await hashPassword(PASSWORD, PEPPER)).not.toBe(stored)
  })

  it('verifies only the right password with the right pepper', async () => {
    const stored = await hashPassword(PASSWORD, PEPPER)
    expect(await verifyPassword(PASSWORD, stored, PEPPER)).toEqual({ ok: true, rehash: false })
    expect((await verifyPassword('Wrong-password-123!', stored, PEPPER)).ok).toBe(false)
    expect((await verifyPassword(PASSWORD, stored, 'another-pepper-0123456789abcdef01')).ok).toBe(false)
  })

  it('matches the documented format and flags outdated iterations', async () => {
    const stored = await legacyHash(PASSWORD, 1_000)
    expect(await verifyPassword(PASSWORD, stored, PEPPER)).toEqual({ ok: true, rehash: true })
  })

  it('rejects malformed hashes', async () => {
    expect((await verifyPassword(PASSWORD, 'not-a-hash', PEPPER)).ok).toBe(false)
    expect((await verifyPassword(PASSWORD, `pbkdf2-sha256$200000$${'0'.repeat(32)}$${'0'.repeat(64)}`, PEPPER)).ok).toBe(false)
  })

  it('fails closed without a strong pepper', async () => {
    await expect(hashPassword(PASSWORD, '')).rejects.toThrow(/AUTH_PEPPER/)
    await expect(hashPassword(PASSWORD, 'short')).rejects.toThrow(/AUTH_PEPPER/)
    await expect(hashPassword(PASSWORD, undefined as unknown as string)).rejects.toThrow(/AUTH_PEPPER/)
  })

  it('upgrades an outdated hash on successful login', async () => {
    await bootstrapAdmin()
    const outdated = await legacyHash(PASSWORD, 1_000)
    await runInDurableObject(main(), (_, state) => { state.storage.sql.exec('UPDATE users SET password_hash = ?', outdated) })
    const response = await call('/api/auth/login', { method: 'POST', body: { username: loginName('owner'), password: PASSWORD } })
    expect(response.status).toBe(200)
    const upgraded = await storedHash()
    expect(upgraded).not.toBe(outdated)
    expect(upgraded.startsWith(`pbkdf2-sha256$${PASSWORD_ITERATIONS}$`)).toBe(true)
  })

  it('does not upgrade the hash after a failed login', async () => {
    await bootstrapAdmin()
    const outdated = await legacyHash(PASSWORD, 1_000)
    await runInDurableObject(main(), (_, state) => { state.storage.sql.exec('UPDATE users SET password_hash = ?', outdated) })
    expect((await call('/api/auth/login', { method: 'POST', body: { username: loginName('owner'), password: 'Wrong-password-123!' } })).status).toBe(401)
    expect(await storedHash()).toBe(outdated)
  })

  it('recovers an admin with a temporary password through the Db RPC', async () => {
    await bootstrapAdmin()
    expect(await main().recoverAdmin(loginName('owner'), 'Recovered-password-123!')).toEqual({ success: true })
    const response = await call('/api/auth/login', { method: 'POST', body: { username: loginName('owner'), password: 'Recovered-password-123!' } })
    expect(response.status).toBe(200)
    expect((await response.json<{ user: { must_change_password: boolean } }>()).user.must_change_password).toBe(true)
  })
})

describe.skipIf(!STARTER_ACCOUNTS)('changing the own password', () => {
  const NEW = 'Another-password-123!'
  const WRONG = 'Wrong-password-123!'
  const change = (cookie: string, currentPassword: string, newPassword = NEW) => call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword, newPassword } })
  const signIn = async () => (await call('/api/auth/login', { method: 'POST', body: { username: loginName('owner'), password: PASSWORD } })).headers.get('set-cookie')!.split(';')[0]!

  it('limits wrong passwords per session, also when sent at once; another session of the same account goes on', async () => {
    const { cookie } = await bootstrapAdmin()
    const other = await signIn()
    const answers = await Promise.all(Array.from({ length: 8 }, () => change(cookie, WRONG)))
    expect(answers.map(answer => answer.status).sort()).toEqual([400, 400, 400, 400, 400, 429, 429, 429])
    const blocked = await change(cookie, PASSWORD)
    expect([blocked.status, (await blocked.json<{ error: string }>()).error]).toEqual([429, 'Terlalu banyak percobaan. Coba lagi nanti.'])
    expect((await change(other, PASSWORD)).status).toBe(200)
  })

  it('counts only wrong passwords, and lets the session try again after 15 minutes', async () => {
    const { cookie } = await bootstrapAdmin()
    for (let i = 0; i < 6; i++) expect((await change(cookie, PASSWORD, 'short')).status).toBe(400) // the new one is refused: no attempt
    for (let i = 0; i < 5; i++) expect((await change(cookie, WRONG)).status).toBe(400)
    expect((await change(cookie, PASSWORD)).status).toBe(429)
    const wait = await runInDurableObject(main(), (_, state) => {
      const { reset_at } = state.storage.sql.exec<{ reset_at: number }>("SELECT reset_at FROM auth_attempts WHERE key LIKE 'confirm:%'").one()
      state.storage.sql.exec("UPDATE auth_attempts SET reset_at = 1 WHERE key LIKE 'confirm:%'")
      return reset_at - Date.now()
    })
    expect(wait).toBeLessThanOrEqual(15 * 60_000)
    expect((await change(cookie, PASSWORD)).status).toBe(200)
  })
})

describe('emailValue', () => {
  it('trims and lowercases a valid email; refuses anything else', () => {
    expect(emailValue('  Owner@Example.TEST ')).toBe('owner@example.test')
    for (const value of ['owner', 'owner@example', 'a b@example.test', `${'a'.repeat(250)}@x.id`, 42, null]) expect(emailValue(value)).toBeNull()
  })
})

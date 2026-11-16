import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { PASSWORD_ITERATIONS, emailValue, hashPassword, verifyPassword } from '@/features/auth/server'
import { PASSWORD, bootstrapAdmin, call, loginName } from '../../../tests/helpers'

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

describe('emailValue', () => {
  it('trims and lowercases a valid email; refuses anything else', () => {
    expect(emailValue('  Owner@Example.TEST ')).toBe('owner@example.test')
    for (const value of ['owner', 'owner@example', 'a b@example.test', `${'a'.repeat(250)}@x.id`, 42, null]) expect(emailValue(value)).toBeNull()
  })
})

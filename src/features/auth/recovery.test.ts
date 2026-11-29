import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { hashPassword, insertAccount, recoverWithCode, recoveryAdmins, RECOVERY_MAX_LIFETIME } from './server'
import { PASSWORD, bootstrapAdmin, call, cookieOf, loginName } from '../../../tests/helpers'

// The test Worker has no ADMIN_RECOVERY_CODE (it is not in .dev.vars.example), so the recovery runs inside the object
// with an explicit expected code.
const main = () => env.DB.get(env.DB.idFromName('main'))
const NEW_PASSWORD = 'Recovered-password-123!'
const codeExpiring = (inMs: number) => `${Math.floor((Date.now() + inMs) / 1000)}.${'r'.repeat(43)}`
const CODE = codeExpiring(60 * 60 * 1000)
const INVALID = { error: 'Kode pemulihan salah, sudah dipakai, atau kedaluwarsa.', status: 403 }

const admins = (given: unknown, expected = CODE, client = 'client-1') =>
  runInDurableObject(main(), (_instance, state) => recoveryAdmins(state.storage, expected, given, client))
const recover = (given: unknown, input: Record<string, unknown>, expected = CODE, client = 'client-1') =>
  runInDurableObject(main(), (_instance, state) => recoverWithCode(state.storage, env.AUTH_PEPPER, expected, given, client, input))
const login = (name: string, password: string) => call('/api/auth/login', { method: 'POST', body: { username: loginName(name), password } })
const addMember = (name: string) => runInDurableObject(main(), async (_instance, state) => {
  const hash = await hashPassword(PASSWORD, env.AUTH_PEPPER)
  const result = insertAccount(state.storage.sql, loginName(name), hash, 'member')
  if ('error' in result) throw new Error(result.error)
  return result.user
})

describe('admin recovery', () => {
  it('lists the active admins, then sets a new name and password and ends the old sessions', async () => {
    const { cookie, user } = await bootstrapAdmin('owner')
    expect(await admins(CODE)).toEqual({ admins: [{ id: user.id, name: loginName('owner') }] })
    expect(await recover(CODE, { id: user.id, name: loginName('boss'), password: NEW_PASSWORD })).toEqual({ success: true })

    expect((await (await call('/api/auth/me', { cookie })).json<{ user: unknown }>()).user).toBeNull()
    expect((await login('owner', PASSWORD)).status).toBe(401)
    expect((await login('boss', PASSWORD)).status).toBe(401)
    const signedIn = await login('boss', NEW_PASSWORD)
    expect(signedIn.status).toBe(200)
    expect((await signedIn.json<{ user: { must_change_password: boolean } }>()).user.must_change_password).toBe(false)
    expect(cookieOf(signedIn)).not.toBe(cookie)
  })

  it('keeps the name when none is given, and stores only the digest of the code', async () => {
    const { user } = await bootstrapAdmin('owner')
    expect(await recover(CODE, { id: user.id, password: NEW_PASSWORD })).toEqual({ success: true })
    expect((await login('owner', NEW_PASSWORD)).status).toBe(200)
    const stored = await runInDurableObject(main(), (_instance, state) => state.storage.sql.exec<{ code_hash: string }>('SELECT code_hash FROM auth_recovery_codes').toArray())
    expect(stored).toHaveLength(1)
    expect(stored[0]!.code_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(stored[0]!.code_hash).not.toContain(CODE.split('.')[1])
  })

  it('refuses a wrong code alike whether or not admins exist, and limits the attempts', async () => {
    expect(await admins('nope')).toEqual(INVALID)
    const { user } = await bootstrapAdmin('owner')
    expect(await admins(CODE.slice(0, -1))).toEqual(INVALID)
    expect(await admins(undefined)).toEqual(INVALID)
    expect(await recover('nope', { id: user.id, password: NEW_PASSWORD })).toEqual(INVALID)
    expect(await recover(`${CODE}x`, { id: user.id, password: NEW_PASSWORD })).toEqual(INVALID)
    expect(await recover(CODE, { id: user.id, password: NEW_PASSWORD })).toEqual({ error: 'Terlalu banyak percobaan. Coba lagi nanti.', status: 429 })
    expect(await recover(CODE, { id: user.id, password: NEW_PASSWORD }, CODE, 'client-2')).toEqual({ success: true })
  })

  it('refuses an expired code and one that expires too far ahead', async () => {
    const { user } = await bootstrapAdmin('owner')
    const expired = codeExpiring(-1000)
    expect(await admins(expired, expired)).toEqual(INVALID)
    expect(await recover(expired, { id: user.id, password: NEW_PASSWORD }, expired)).toEqual(INVALID)
    const tooLong = codeExpiring(RECOVERY_MAX_LIFETIME + 60 * 60 * 1000)
    expect(await admins(tooLong, tooLong)).toEqual(INVALID)
    expect((await login('owner', PASSWORD)).status).toBe(200)
  })

  it('works once', async () => {
    const { user } = await bootstrapAdmin('owner')
    expect(await recover(CODE, { id: user.id, password: NEW_PASSWORD })).toEqual({ success: true })
    expect(await admins(CODE)).toEqual(INVALID)
    expect(await recover(CODE, { id: user.id, password: 'Another-password-123!' })).toEqual(INVALID)
    expect((await login('owner', NEW_PASSWORD)).status).toBe(200)
  })

  it('recovers only an active admin, answering any other account like a wrong code', async () => {
    const { user } = await bootstrapAdmin('owner')
    const member = await addMember('member')
    expect(await admins(CODE)).toEqual({ admins: [{ id: user.id, name: loginName('owner') }] })
    expect(await recover(CODE, { id: member.id, password: NEW_PASSWORD })).toEqual(INVALID)
    expect(await recover(CODE, { id: 999, password: NEW_PASSWORD })).toEqual(INVALID)
    expect((await login('member', PASSWORD)).status).toBe(200)
    // The code was not used up by those refusals.
    expect(await recover(CODE, { id: user.id, password: NEW_PASSWORD })).toEqual({ success: true })
  })

  it('refuses a name another account has, and bad input, without using the code', async () => {
    const { user } = await bootstrapAdmin('owner')
    await addMember('member')
    expect(await recover(CODE, { id: user.id, name: loginName('member'), password: NEW_PASSWORD })).toMatchObject({ status: 409 })
    expect(await recover(CODE, { id: user.id, password: 'short' })).toMatchObject({ status: 400 })
    expect(await recover(CODE, { id: user.id, name: '!', password: NEW_PASSWORD })).toMatchObject({ status: 400 })
    expect(await recover(CODE, { id: user.id, password: NEW_PASSWORD })).toEqual({ success: true })
  })

  it('is off without the secret: no API, no page; the build says it supports it', async () => {
    await bootstrapAdmin('owner')
    expect((await call('/api/auth/recovery', { method: 'POST', body: { code: CODE } })).status).toBe(404)
    expect((await call('/recover')).status).toBe(404)
    expect((await (await call('/api/version')).json<{ capabilities: string[] }>()).capabilities).toContain('admin-recovery')
  })
})

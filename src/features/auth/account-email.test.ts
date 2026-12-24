import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOGIN, PROJECT } from '@/app.config'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { AuthUserResult } from './contract'
import { GET } from './routes/api/auth/google/[action]'
import { NO_PASSWORD, accountByVerifiedEmail, insertAccount, loginValue, recordVerifiedEmail } from './server'
import { SIGNUP_EDITABLE, bootstrapAdmin, call, cookieOf, loginName } from '../../../tests/helpers'

// ProjectConfig `accountPerEmail`, whatever this project sets.
const own = PROJECT.accountPerEmail
beforeEach(() => { PROJECT.accountPerEmail = true })
afterEach(() => { if (own === undefined) delete PROJECT.accountPerEmail; else PROJECT.accountPerEmail = own })

const GMAIL = 'budi@gmail.com'
const main = () => database(env)
const inMain = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => state.storage.transactionSync(() => run(state.storage.sql)))
const google = (sub: string, email: string, hd?: string) => main().authGoogleLogin(sub, email, 'Budi', undefined, hd)
const users = () => inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)
const identities = () => inMain(sql => sql.exec<{ sub: string; user_id: number }>('SELECT sub, user_id FROM auth_google_identities ORDER BY sub').toArray())
const verified = () => inMain(sql => sql.exec<{ email: string; user_id: number; google: number }>('SELECT email, user_id, google FROM auth_verified_emails ORDER BY user_id, email').toArray())
const find = (email: string) => inMain(sql => accountByVerifiedEmail(sql, email))
const signup = (open: boolean) => inMain(sql => {
  sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', ?, '') ON CONFLICT (key) DO UPDATE SET value = excluded.value", String(open))
})
const idOf = (result: AuthUserResult) => { if ('error' in result) throw new Error(result.error); return result.user.id }

/** An account as a plugin's own login makes it; `email` when it checked a code sent there. */
const member = (name: string, email?: string) => inMain(sql => {
  const id = idOf(insertAccount(sql, loginValue(loginName(name))!, NO_PASSWORD, 'member', false))
  if (email) recordVerifiedEmail(sql, id, email)
  return id
})
/** What the login by a code of a plugin does (README, "One account per verified email"). */
const codeLogin = (email: string, name: string) => inMain(sql => {
  const found = accountByVerifiedEmail(sql, email)
  if (found && 'error' in found) return found
  const account = found ?? insertAccount(sql, loginValue(loginName(name))!, NO_PASSWORD, 'member', false)
  if (!('error' in account)) recordVerifiedEmail(sql, account.user.id, email)
  return account
})

/** The login is refused: no account, no Google link, and no session is made. */
async function expectRefused(sub: string, email: string, status: number, hd?: string) {
  const before = [await users(), await identities()]
  expect(await google(sub, email, hd)).toMatchObject({ status, error: expect.any(String) })
  expect([await users(), await identities()]).toEqual(before)
}

describe('without ProjectConfig accountPerEmail', () => {
  it.skipIf(!SIGNUP_EDITABLE)('gives a new Google identity its own account and records nothing', async () => {
    delete PROJECT.accountPerEmail
    await bootstrapAdmin()
    await signup(true)
    const id = await member('kode', GMAIL)
    const first = idOf(await google('sub-1', GMAIL))
    expect(first).not.toBe(id)
    expect(await verified()).toEqual([{ email: GMAIL, user_id: id, google: 0 }])
    await signup(false)
    await expectRefused('sub-2', GMAIL, 409)
  })
})

describe('ProjectConfig accountPerEmail', () => {
  let admin = 0
  beforeEach(async () => { admin = (await bootstrapAdmin()).user.id; await signup(true) })

  it('joins the account a plugin proved the email of, also while signup is closed', async () => {
    const id = await member('kode', GMAIL)
    await signup(false)
    const result = await google('sub-1', GMAIL)
    expect(idOf(result)).toBe(id)
    expect(result).toMatchObject({ user: { role: 'member', email: GMAIL }, token: expect.any(String) })
    expect(await identities()).toEqual([{ sub: 'sub-1', user_id: id }])
    // From now on by `sub`, whatever the email.
    expect(idOf(await google('sub-1', 'lain@gmail.com'))).toBe(id)
    expect(await users()).toBe(2)
  })

  it.skipIf(!SIGNUP_EDITABLE)('lets a login by code find the account a Google login made', async () => {
    const id = idOf(await google('sub-1', GMAIL))
    expect(await verified()).toEqual([{ email: GMAIL, user_id: id, google: 1 }])
    expect(idOf(await codeLogin(GMAIL, 'kode'))).toBe(id)
    expect(await verified()).toEqual([{ email: GMAIL, user_id: id, google: 0 }])
    expect(await users()).toBe(2)
  })

  it('compares emails trimmed and in lower case on both sides', async () => {
    const id = await member('kode', '  Budi@Gmail.COM ')
    expect(idOf((await find('BUDI@gmail.com '))!)).toBe(id)
    expect(idOf(await google('sub-1', ' BUDI@GMAIL.com'))).toBe(id)
    expect(await find('budi@gmail.co')).toBeNull()
    expect(await find('bukan email')).toBeNull()
  })

  it.skipIf(!SIGNUP_EDITABLE)('does not join an email that was only typed or shown', async () => {
    // A login name typed at signup (login by email), and the contact email in users.profile_email.
    const id = await member('budi')
    await inMain(sql => { sql.exec('UPDATE users SET profile_email = ? WHERE id = ?', GMAIL, id) })
    expect(await find(GMAIL)).toBeNull()
    expect(idOf(await google('sub-1', GMAIL))).not.toBe(id)
    const typed = await google('sub-2', loginName('budi').includes('@') ? loginName('budi') : 'budi@example.test', 'example.test')
    if (LOGIN === 'email') expect(typed).toHaveProperty('error')
    else expect(idOf(typed)).not.toBe(id)
    expect((await identities()).some(identity => identity.user_id === id)).toBe(false)
  })

  it('refuses the email of an admin account', async () => {
    // The first admin, not a second one: a project may allow only one.
    await inMain(sql => recordVerifiedEmail(sql, admin, GMAIL))
    await expectRefused('sub-1', GMAIL, 403)
    expect(await find(GMAIL)).toMatchObject({ status: 403 })
    expect(await codeLogin(GMAIL, 'baru')).toMatchObject({ status: 403 })
    // The role it has now counts, also for an account made admin later.
    const role = (value: string) => inMain(sql => { sql.exec('UPDATE users SET role = ? WHERE id = ?', value, admin) })
    await role('member')
    expect(idOf((await find(GMAIL))!)).toBe(admin)
    await role('admin')
    expect(await find(GMAIL)).toMatchObject({ status: 403 })
  })

  it('refuses the email of a deactivated account, without making another one', async () => {
    const id = await member('kode', GMAIL)
    await inMain(sql => { sql.exec('UPDATE users SET active = 0 WHERE id = ?', id) })
    await expectRefused('sub-1', GMAIL, 403)
    expect(await find(GMAIL)).toEqual({ error: 'Akun dinonaktifkan.', status: 403 })
    expect(await codeLogin(GMAIL, 'baru')).toMatchObject({ status: 403 })
  })

  it('refuses an email two accounts proved', async () => {
    await member('satu', GMAIL)
    await member('dua', GMAIL)
    await expectRefused('sub-1', GMAIL, 409)
    expect(await find(GMAIL)).toMatchObject({ status: 409 })
  })

  it('refuses an account that must still change its temporary password, and does not link it', async () => {
    const id = await member('kode', GMAIL)
    await inMain(sql => { sql.exec('UPDATE users SET must_change_password = 1 WHERE id = ?', id) })
    await expectRefused('sub-1', GMAIL, 403)
  })

  it.skipIf(!SIGNUP_EDITABLE)('neither joins nor records an address Google is not the authority for', async () => {
    const id = await member('kode', 'budi@yahoo.test')
    const separate = idOf(await google('sub-1', 'budi@yahoo.test'))
    expect(separate).not.toBe(id)
    for (const [sub, address] of [['sub-2', 'ani@yahoo.test'], ['sub-3', 'ani@gmail.com.evil.test'], ['sub-4', 'ani@notgmail.com']] as const) {
      expect(idOf(await google(sub, address))).toBeGreaterThan(separate)
      expect(await find(address), address).toBeNull()
    }
    for (const hd of ['', null, 1, true]) await main().authGoogleLogin('sub-2', 'ani@yahoo.test', 'Ani', undefined, hd)
    expect(await verified()).toEqual([{ email: 'budi@yahoo.test', user_id: id, google: 0 }])
  })

  it('joins the address of a Google Workspace account', async () => {
    const id = await member('kode', 'budi@kantor.test')
    expect(idOf(await google('sub-1', 'budi@kantor.test', 'kantor.test'))).toBe(id)
  })

  it.skipIf(!SIGNUP_EDITABLE)('stops counting an address Google no longer reports, unless a code proved it', async () => {
    const id = idOf(await google('sub-1', 'budi@kantor.test', 'kantor.test'))
    expect(idOf((await find('budi@kantor.test'))!)).toBe(id)
    await google('sub-1', GMAIL)
    expect(await find('budi@kantor.test')).toBeNull()
    // The old address went to a new colleague, who gets an account of their own. With login by email it is still the
    // login name of the first account, so the colleague is refused: in no project do they get into that account.
    if (LOGIN === 'email') await expectRefused('sub-2', 'budi@kantor.test', 409, 'kantor.test')
    else {
      const colleague = idOf(await google('sub-2', 'budi@kantor.test', 'kantor.test'))
      expect(colleague).not.toBe(id)
      expect(idOf((await find('budi@kantor.test'))!)).toBe(colleague)
      // Reported again, but Google is no longer the authority.
      await google('sub-2', 'budi@kantor.test')
    }
    expect(await find('budi@kantor.test')).toBeNull()

    await inMain(sql => recordVerifiedEmail(sql, id, GMAIL))
    await google('sub-1', 'baru@gmail.com')
    expect(idOf((await find(GMAIL))!)).toBe(id)
    expect(idOf((await find('baru@gmail.com'))!)).toBe(id)
  })

  it.skipIf(!SIGNUP_EDITABLE)('keeps a login by code on its account when an older Google account has the same email', async () => {
    delete PROJECT.accountPerEmail
    const older = idOf(await google('sub-1', GMAIL))
    PROJECT.accountPerEmail = true
    const byCode = idOf(await codeLogin(GMAIL, 'kode'))
    expect(byCode).not.toBe(older)
    expect(idOf(await google('sub-1', GMAIL))).toBe(older)
    expect(idOf(await codeLogin(GMAIL, 'kode'))).toBe(byCode)
    // A third identity with that email has two accounts to choose from: refused.
    await expectRefused('sub-2', GMAIL, 409)
  })
})

describe('the Google callback', () => {
  it('passes on the Workspace claim, and signs nobody in when the login is refused', async () => {
    const { cookie, user: admin } = await bootstrapAdmin()
    expect((await call('/api/admin/settings/auth-google', { method: 'PUT', cookie, body: { changes: { 'auth.googleEnabled': true, 'auth.googleClientId': 'google-test-client.apps.googleusercontent.com', 'auth.googleClientSecret': 'google-test-secret' } } })).ok).toBe(true)
    const app = new Hono<Env>().get('/api/auth/google/:action', GET)
    let profile: object = {}
    const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      Response.json(String(input).endsWith('/token') ? { access_token: 'a', token_type: 'Bearer' } : { email_verified: true, ...profile }))
    const callback = async (claims: object) => {
      profile = claims
      const start = await app.request('http://example.com/api/auth/google/start?next=/app', {}, env)
      const state = new URL(start.headers.get('location')!).searchParams.get('state')!
      const response = await app.request(`http://example.com/api/auth/google/callback?state=${state}&code=x`, { headers: { Cookie: cookieOf(start) } }, env)
      return { to: response.headers.get('location'), session: response.headers.getSetCookie().some(value => value.includes('_session=')) }
    }
    try {
      const id = await member('kode', 'budi@kantor.test')
      expect(await callback({ sub: 'sub-1', email: 'budi@kantor.test', hd: 'kantor.test' })).toEqual({ to: '/app', session: true })
      expect(await identities()).toEqual([{ sub: 'sub-1', user_id: id }])
      await inMain(sql => recordVerifiedEmail(sql, admin.id, GMAIL))
      expect(await callback({ sub: 'sub-2', email: GMAIL })).toEqual({ to: '/login?google_error=1', session: false })
      expect(await identities()).toHaveLength(1)
    } finally { network.mockRestore() }
  })
})

describe('recordVerifiedEmail', () => {
  it('becomes the contact email of an account without one, and goes with the account', async () => {
    await bootstrapAdmin()
    const id = await member('kode', ' Ani@Example.test')
    const contact = () => inMain(sql => sql.exec<{ profile_email: string }>('SELECT profile_email FROM users WHERE id = ?', id).one().profile_email)
    expect(await contact()).toBe('ani@example.test')
    await inMain(sql => recordVerifiedEmail(sql, id, 'kedua@example.test'))
    expect(await contact()).toBe('ani@example.test')
    expect(await find('kedua@example.test')).toMatchObject({ user: { id, has_password: false } })
    await expect(inMain(sql => { try { recordVerifiedEmail(sql, id, 'bukan email'); return 'recorded' } catch (error) { return (error as Error).message } })).resolves.toMatch(/not an email/)
    await inMain(sql => { sql.exec('DELETE FROM users WHERE id = ?', id) })
    expect(await verified()).toEqual([])
  })
})

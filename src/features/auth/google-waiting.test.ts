import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { LOGIN, PROJECT } from '@/app.config'
import { invalidatePublicSettings } from '@/features/settings/read'
import { database } from '@/server/db'
import type { AuthUser, AuthUserResult } from './contract'
import { NO_PASSWORD, insertAccount, loginValue, recordVerifiedEmail } from './server'
import { MULTIPLE_ADMINS, PASSWORD, SIGNUP_EDITABLE, bootstrapAdmin, call, loginName, secretOf } from '../../../tests/helpers'

// A member added by its Google email in Google-only mode; the first Google login with that address takes it over.
const GMAIL = 'ani.lestari@gmail.com'
const CLOSED = { status: 409, code: 'registration_closed' }
const main = () => database(env)
const inMain = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => state.storage.transactionSync(() => run(state.storage.sql)))
const set = (key: string, value: unknown) => inMain(sql => {
  sql.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, 'now')", key, JSON.stringify(value))
  invalidatePublicSettings(sql)
})
const google = (sub: string, email: string, hd?: string) => main().authGoogleLogin(sub, email, 'Nama Google', undefined, hd)
const waiting = () => inMain(sql => sql.exec<{ email: string; user_id: number }>('SELECT * FROM auth_google_waiting').toArray())
const identities = () => inMain(sql => sql.exec<{ sub: string; user_id: number }>('SELECT * FROM auth_google_identities').toArray())
const users = () => inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)
const userOf = (result: AuthUserResult) => { if ('error' in result) throw new Error(result.error); return result.user }

let admin = { cookie: '', token: '', id: 0 }
const add = (google_email: unknown, more: object = {}) => main().createUser(admin.token, { google_email, ...more })
const change = (id: number, body: object) => main().updateUser(admin.token, id, body)
const listed = async (query = '') => {
  const result = await main().listUsers(admin.token, query)
  if ('error' in result) throw new Error(result.error)
  return result.items as AuthUser[]
}

beforeEach(async () => {
  const { cookie, user } = await bootstrapAdmin()
  admin = { cookie, token: cookie.split('=')[1]!, id: user.id }
  await set('auth.loginMode', 'google-only')
  await set('auth.publicSignup', false)
})

describe('adding a member by Google email', () => {
  it('makes a member without a password that the list shows as waiting, found by its address', async () => {
    const user = userOf(await add('  Ani.Lestari@Gmail.com ', { display_name: 'Ani' }))
    expect(user).toMatchObject({ role: 'member', active: true, must_change_password: false, display_name: 'Ani', email: GMAIL, google_waiting: true })
    if (LOGIN === 'email') expect(user.username).toBe(GMAIL)
    expect(await waiting()).toEqual([{ email: GMAIL, user_id: user.id }])
    expect(await listed('?q=lestari%40gmail')).toMatchObject([{ id: user.id, email: GMAIL, google_waiting: true }])
    expect((await listed()).find(item => item.id === admin.id)).not.toHaveProperty('google_waiting')
    expect(await inMain(sql => sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id).one().password_hash)).toBe(NO_PASSWORD)
  })

  it.skipIf(!!PROJECT.replace?.['/api/admin/users'])('goes through the users API, for an admin only', async () => {
    const send = (cookie: string) => call('/api/admin/users', { method: 'POST', cookie, body: { google_email: GMAIL } })
    expect((await send('')).status).toBe(401)
    expect((await send(admin.cookie)).status).toBe(201)
    const member = await google('sub-1', GMAIL)
    if ('error' in member) throw new Error(member.error)
    expect((await call('/api/admin/users', { method: 'POST', cookie: `${admin.cookie.split('=')[0]}=${member.token}`, body: { google_email: 'lain@gmail.com' } })).status).toBe(403)
  })

  it('refuses another role, a password, a bad address or name, and the password mode', async () => {
    for (const [email, more] of [['bukan email', {}], [7, {}], [GMAIL, { role: 'admin' }], [GMAIL, { password: secretOf('member') }], [GMAIL, { username: 'ani' }], [GMAIL, { display_name: 'x'.repeat(201) }]] as const) {
      expect(await add(email, more), JSON.stringify([email, more])).toMatchObject({ status: 400 })
    }
    await set('auth.loginMode', 'password')
    expect(await add(GMAIL)).toMatchObject({ status: 403 })
    expect(await users()).toBe(1)
  })

  it('refuses an address that waits already or that another account has', async () => {
    userOf(await add(GMAIL))
    expect(await add('ANI.lestari@gmail.com')).toMatchObject({ status: 409 })
    await inMain(sql => {
      sql.exec("UPDATE users SET profile_email = 'kontak@gmail.com' WHERE id = ?", admin.id)
      recordVerifiedEmail(sql, admin.id, 'terbukti@gmail.com')
    })
    for (const email of ['kontak@gmail.com', 'terbukti@gmail.com', ...LOGIN === 'email' ? [loginName('owner')] : []]) expect(await add(email), email).toMatchObject({ status: 409 })
    expect(await users()).toBe(2)
  })
})

describe('the first Google login', () => {
  it('takes the account over once, while signup is closed, and goes by sub from then on', async () => {
    const { id } = userOf(await add(GMAIL, { display_name: 'Ani' }))
    const result = await google('sub-1', ' ANI.Lestari@gmail.com')
    expect(result).toMatchObject({ token: expect.any(String), user: { id, role: 'member', display_name: 'Ani', email: GMAIL } })
    expect([await waiting(), await identities()]).toEqual([[], [{ sub: 'sub-1', user_id: id }]])
    expect((await listed()).find(item => item.id === id)).not.toHaveProperty('google_waiting')
    // The address is used up: another Google identity with it stays out, or joins the account that proved the address
    // where the project wants one account per email. The first one stays in.
    expect(await google('sub-2', GMAIL)).toMatchObject(PROJECT.accountPerEmail ? { user: { id } } : CLOSED)
    expect(userOf(await google('sub-1', 'pindah@gmail.com')).id).toBe(id)
    expect(await users()).toBe(2)
  })

  it('takes the Google name when the admin gave none, and accepts a Workspace address', async () => {
    const { id } = userOf(await add('ani@kantor.example'))
    expect(await google('sub-1', 'ani@kantor.example', 'kantor.example')).toMatchObject({ user: { id, display_name: 'Nama Google' } })
  })

  it('answers the same for an address Google is not the authority for and one nobody added', async () => {
    userOf(await add('ani@yahoo.com'))
    const refused = await google('sub-1', 'ani@yahoo.com')
    expect(refused).toMatchObject(CLOSED)
    expect(await google('sub-2', 'orang@yahoo.com')).toEqual(refused)
    expect(await google('sub-3', 'orang@gmail.com')).toEqual(refused)
    expect([(await waiting()).length, await identities(), await users()]).toEqual([1, [], 2])
  })

  it('does not take over a deactivated or a deleted account', async () => {
    const { id } = userOf(await add(GMAIL))
    expect(await change(id, { active: false })).toEqual({ success: true })
    await set('auth.publicSignup', true) // no second account either
    expect(await google('sub-1', GMAIL)).toMatchObject({ status: 403 })
    await set('auth.publicSignup', false)
    expect([await identities(), await users()]).toEqual([[], 2])
    expect(await change(id, { active: true })).toEqual({ success: true })
    expect(await main().deleteUser(admin.token, id)).toEqual({ success: true })
    expect(await waiting()).toEqual([])
    expect(await google('sub-1', GMAIL)).toMatchObject(CLOSED)
    expect(await users()).toBe(1)
  })

  it('never opens an account that is an admin, has a password, or has a Google identity', async () => {
    const { id } = userOf(await add(GMAIL))
    expect(await change(id, { role: 'admin', current_password: PASSWORD })).toMatchObject({ status: 409 })
    // Rows only a plugin's own SQL could make.
    for (const [spoil, repair] of [
      ...(MULTIPLE_ADMINS ? [["UPDATE users SET role = 'admin' WHERE id = ?", "UPDATE users SET role = 'member' WHERE id = ?"]] : []),
      ["UPDATE users SET password_hash = 'x' WHERE id = ?", `UPDATE users SET password_hash = '${NO_PASSWORD}' WHERE id = ?`],
      ["INSERT INTO auth_google_identities (sub, user_id) VALUES ('milik-lain', ?)", 'DELETE FROM auth_google_identities WHERE user_id = ?'],
    ]) {
      await inMain(sql => { sql.exec(spoil!, id) })
      expect(await google('sub-1', GMAIL), spoil).toMatchObject(CLOSED)
      await inMain(sql => { sql.exec(repair!, id) })
    }
    expect(userOf(await google('sub-1', GMAIL)).id).toBe(id)
  })

  it.skipIf(!SIGNUP_EDITABLE)('takes the added account over also while signup is open', async () => {
    const { id } = userOf(await add(GMAIL))
    await set('auth.publicSignup', true)
    expect(userOf(await google('sub-1', GMAIL)).id).toBe(id)
    expect(await users()).toBe(2)
  })
})

describe('back in the password mode', () => {
  it('keeps waiting for Google, and no password opens it', async () => {
    const { id } = userOf(await add(GMAIL))
    await set('auth.loginMode', 'password')
    const [item] = await listed('?q=lestari')
    expect(item).toMatchObject({ id, google_waiting: true })
    for (const password of [NO_PASSWORD, secretOf('member')]) expect(await main().login(item!.username, password, 'test')).toMatchObject({ error: expect.any(String) })
    expect(userOf(await google('sub-1', GMAIL)).id).toBe(id)
  })

  it('becomes a password account when an admin sets one, and Google no longer opens it', async () => {
    const { id } = userOf(await add(GMAIL))
    expect(await change(id, { password: secretOf('member') })).toMatchObject({ status: 403 })
    await set('auth.loginMode', 'password')
    expect(await change(id, { password: secretOf('member') })).toEqual({ success: true })
    expect(await waiting()).toEqual([])
    const [item] = (await listed()).filter(user => user.id === id)
    expect(item).not.toHaveProperty('google_waiting')
    expect(await main().login(item!.username, secretOf('member'), 'test')).toMatchObject({ user: { id, must_change_password: true } })
    expect(await google('sub-1', GMAIL)).toMatchObject(CLOSED)
  })
})

it('leaves a plugin account without a password alone', async () => {
  // Its login email is known, but nobody added it by its Google email.
  await inMain(sql => insertAccount(sql, loginValue(loginName('budi'))!, NO_PASSWORD, 'member', false))
  expect(await google('sub-1', loginName('budi').includes('@') ? loginName('budi') : 'budi@gmail.com', 'example.test')).toMatchObject(CLOSED)
})

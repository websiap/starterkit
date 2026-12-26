import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { NO_PASSWORD, insertAccount } from '@/features/auth/server'
import { database } from '@/server/db'
import plugin from './plugin'
import { PASSWORD, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// Who is on the team: every account sees all orders and participants with email and number.
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(database(env), (_, state) => callback(state.storage.sql))
const html = (path: string, cookie?: string) => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const register = () => call('/api/auth/register', { method: 'POST', body: { username: 'orang_luar', password: PASSWORD } })
const google = (sub: string, email = `${sub}@example.test`) => database(env).authGoogleLogin(sub, email)
const users = () => inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)
const set = (key: string, value: unknown) => inMain((sql) => { sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 'now')", key, JSON.stringify(value)) })
/** A Petugas who joined by signing up with Google, when an older version still allowed it. */
const joinedByGoogle = (sub: string) => inMain((sql) => {
  const account = insertAccount(sql, sub, NO_PASSWORD, 'member', false)
  if ('error' in account) throw new Error(account.error)
  sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', sub, account.user.id)
})

describe('joining the team', () => {
  it('is closed to a stranger: by password, through Google, and on the way to connect an AI assistant', async () => {
    await bootstrapAdmin()
    expect((await register()).status).toBe(409)
    expect(await google('baru')).toMatchObject({ code: 'registration_closed' })
    expect((await html('/signup')).headers.get('location')).toBe('/login')
    // An AI assistant's authorization sends a visitor to the login (features/mcp/oauth.test.ts), which leads no further.
    expect((await html('/signup?next=%2Foauth%2Fauthorize')).headers.get('location')).toBe('/login?next=%2Foauth%2Fauthorize')
    // Google-only mode, where a first Google login used to make the account.
    await set('auth.loginMode', 'google-only')
    expect(await google('baru')).toMatchObject({ code: 'registration_closed' })
    expect((await register()).status).toBeGreaterThanOrEqual(400)
    expect(await users()).toBe(1)
  })

  it('cannot be opened by an admin, who still makes accounts', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })).status).toBe(422)
    expect((await (await call('/api/admin/settings', { cookie })).json<{ settings: object }>()).settings).not.toHaveProperty(['auth.publicSignup'])
    expect((await register()).status).toBe(409)
    expect((await call('/api/acara', { cookie: await accountSession(cookie, 'petugas') })).status).toBe(200)
  })

  it('takes a new Petugas in Google-only mode by their Google email, who gets in at the first Google login', async () => {
    const { cookie } = await bootstrapAdmin()
    await joinedByGoogle('lama')
    await set('auth.loginMode', 'google-only')
    const add = (body: object) => call('/api/admin/users', { method: 'POST', cookie, body })
    expect((await add({ username: 'petugas', password: PASSWORD, role: 'member' })).status).toBe(403)
    expect(await google('baru', 'petugas@gmail.com')).toMatchObject({ code: 'registration_closed' })
    expect((await add({ google_email: 'petugas@gmail.com', display_name: 'Rina' })).status).toBe(201)
    const login = await google('baru', 'petugas@gmail.com')
    expect(login).toMatchObject({ token: expect.any(String), user: { role: 'member', display_name: 'Rina' } })
    const staff = `${cookie.split('=')[0]}=${'token' in login ? login.token : ''}`
    expect((await call('/api/acara', { cookie: staff })).status).toBe(200)
    expect((await call('/api/admin/users', { cookie: staff })).status).toBe(403)
    // Nobody else comes in with it, a Petugas from before stays, and the login mode is still the same.
    expect(await google('orang_luar')).toMatchObject({ code: 'registration_closed' })
    expect(await google('lama')).toHaveProperty('token')
    expect(await (await call('/api/auth/settings')).json()).toMatchObject({ 'auth.loginMode': 'google-only', 'auth.publicSignup': false })
    expect(await users()).toBe(3)
  })

  it('is closed also with a value saved when it was open, and the accounts stay (event_0013_close_signup)', async () => {
    const { cookie } = await bootstrapAdmin()
    const staff = await accountSession(cookie, 'petugas')
    await joinedByGoogle('lama')
    await set('auth.publicSignup', true)
    const closed = async () => {
      expect((await register()).status).toBe(409)
      expect(await google('baru')).toMatchObject({ code: 'registration_closed' })
      expect(await users()).toBe(3)
      expect(await google('lama')).toHaveProperty('token')
      expect((await call('/api/acara', { cookie: staff })).status).toBe(200)
    }
    // The saved value, as a restored backup of an older version brings it.
    await closed()
    await inMain((sql) => { sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('site.title', '\"Komunitas Contoh\"', 'now')"); sql.exec(plugin.migrations!.find((m) => m.name === 'event_0013_close_signup')!.sql) })
    expect(await inMain((sql) => sql.exec('SELECT key FROM settings').toArray())).toEqual([{ key: 'site.title' }])
    await closed()
    expect(await (await html('/')).text()).toContain('Komunitas Contoh')
  })
})

describe('a session from before the app was renamed', () => {
  it('stays signed in, and signing out or in again replaces its cookie', async () => {
    const { cookie } = await bootstrapAdmin()
    const token = cookie.split('=')[1]!, old = `acara_session=${token}`
    expect(cookie).toBe(`gelarevent_session=${token}`)
    const page = await html('/app', `lain=1; ${old}`)
    expect([page.status, page.headers.getSetCookie()]).toEqual([200, []])
    expect((await html('/app', 'acara_session=salah')).headers.get('location')).toBe('/login?next=%2Fapp')
    // The newer cookie wins, whatever the old one says.
    expect((await html('/app', `acara_session=salah; ${cookie}`)).status).toBe(200)
    expect((await html('/app', `${old}; gelarevent_session=salah`)).status).toBe(302)
    const out = await call('/api/auth/logout', { method: 'POST', cookie: old, body: {} })
    expect(out.headers.getSetCookie()).toEqual([expect.stringMatching(/^gelarevent_session=;.*Max-Age=0/), expect.stringMatching(/^acara_session=;.*Max-Age=0/)])
    expect((await html('/app', old)).status).toBe(302)
  })
})

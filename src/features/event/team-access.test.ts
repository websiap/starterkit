import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import plugin from './plugin'
import { PASSWORD, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// Who is on the team: every account sees all orders and participants with email and number.
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(database(env), (_, state) => callback(state.storage.sql))
const html = (path: string, cookie?: string) => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const register = () => call('/api/auth/register', { method: 'POST', body: { username: 'orang_luar', password: PASSWORD } })
const google = (sub: string) => database(env).authGoogleLogin(sub, `${sub}@example.test`)
const users = () => inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)
const set = (key: string, value: unknown) => inMain((sql) => { sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 'now')", key, JSON.stringify(value)) })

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

  it('takes a new Petugas in Google-only mode only after the admin switches the login mode back (release notes 0.3.2)', async () => {
    const { cookie } = await bootstrapAdmin()
    // A Petugas who joined through Google before the upgrade.
    await set('auth.publicSignup', true)
    expect(await google('lama')).toHaveProperty('token')
    await inMain((sql) => { sql.exec("DELETE FROM settings WHERE key = 'auth.publicSignup'") })
    await set('auth.loginMode', 'google-only')
    const add = () => call('/api/admin/users', { method: 'POST', cookie, body: { username: 'petugas', password: PASSWORD, role: 'member' } })
    expect((await add()).status).toBe(403)
    expect((await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.loginMode': 'password' } } })).status).toBe(200)
    expect((await call('/api/acara', { cookie: await accountSession(cookie, 'petugas') })).status).toBe(200)
    expect(await google('lama')).toHaveProperty('token')
  })

  it('closes at the upgrade where it was open, and the accounts stay (event_0013_close_signup)', async () => {
    const { cookie } = await bootstrapAdmin()
    const staff = await accountSession(cookie, 'petugas')
    await set('auth.publicSignup', true)
    // As the old version: the saved value lets a Google login make an account.
    expect(await google('lama')).toHaveProperty('token')
    await inMain((sql) => { sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('site.title', '\"Komunitas Contoh\"', 'now')"); sql.exec(plugin.migrations!.find((m) => m.name === 'event_0013_close_signup')!.sql) })
    expect((await register()).status).toBe(409)
    expect(await google('baru')).toMatchObject({ code: 'registration_closed' })
    expect(await users()).toBe(3)
    expect(await google('lama')).toHaveProperty('token')
    expect((await call('/api/acara', { cookie: staff })).status).toBe(200)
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

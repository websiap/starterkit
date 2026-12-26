import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import plugin from './plugin'
import { PASSWORD, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// Who is on the team (every account sees the donors and may mark a donation paid), and what an app installed as
// "Donasi" keeps when it becomes "RuangDerma": its sessions, its accounts, its name.
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(database(env), (_, state) => callback(state.storage.sql))
const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const register = (username: string) => call('/api/auth/register', { method: 'POST', body: { username, password: PASSWORD } })
const users = () => inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)

describe('joining the team', () => {
  it('is closed to a stranger: by password, through Google, and on the way to connect an AI assistant', async () => {
    await bootstrapAdmin('6281100000001')
    expect((await register('6281200000009')).status).toBe(409)
    expect(await database(env).authGoogleLogin('google-sub', 'orang@example.test')).toMatchObject({ error: expect.any(String), status: 409 })
    expect((await html('/signup')).headers.get('location')).toBe('/login')
    // An AI assistant's authorization sends a visitor to the login (features/mcp/oauth.test.ts), which leads no further.
    expect((await html('/signup?next=%2Foauth%2Fauthorize')).headers.get('location')).toBe('/login?next=%2Foauth%2Fauthorize')
    expect(await users()).toBe(1)
  })

  it('cannot be opened by an admin, who still makes accounts', async () => {
    const { cookie } = await bootstrapAdmin('6281100000001')
    const save = await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })
    expect(save.status).toBe(422)
    const listing = await (await call('/api/admin/settings', { cookie })).json<{ settings: object }>()
    expect(listing.settings).not.toHaveProperty(['auth.publicSignup'])
    expect((await register('6281200000009')).status).toBe(409)
    expect((await call('/api/admin/users', { method: 'POST', cookie, body: { username: '6281200000002', password: PASSWORD, role: 'member' } })).status).toBe(201)
  })

  it('closes at the upgrade where it was open, and the accounts stay (donations_0027_close_signup)', async () => {
    const { cookie } = await bootstrapAdmin('6281100000001')
    const cs = await accountSession(cookie, '6281200000002')
    await inMain(sql => {
      sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now'), ('site.title', '\"Yayasan Amal\"', 'now')")
      sql.exec(plugin.migrations.find(migration => migration.name === 'donations_0027_close_signup')!.sql)
    })
    expect((await register('6281200000009')).status).toBe(409)
    expect(await users()).toBe(2)
    expect((await call('/api/operasional/donasi?status=pending', { cookie: cs })).status).toBe(200)
    expect(await (await html('/')).text()).toContain('Yayasan Amal')
  })
})

describe('a session from before the app was renamed', () => {
  it('stays signed in, and signing out or in again replaces its cookie', async () => {
    const { cookie } = await bootstrapAdmin('6281100000001')
    const token = cookie.split('=')[1]!, old = `donasi_session=${token}`
    expect(cookie).toBe(`ruangderma_session=${token}`)
    const page = await html('/app', `lain=1; ${old}`)
    expect([page.status, page.headers.getSetCookie()]).toEqual([200, []])
    expect((await html('/app', 'donasi_session=salah')).headers.get('location')).toBe('/login?next=%2Fapp')
    // The newer cookie wins, whatever the old one says.
    expect((await html('/app', `donasi_session=salah; ${cookie}`)).status).toBe(200)
    expect((await html('/app', `${old}; ruangderma_session=salah`)).status).toBe(302)
    const out = await call('/api/auth/logout', { method: 'POST', cookie: old, body: {} })
    expect(out.headers.getSetCookie()).toEqual([expect.stringMatching(/^ruangderma_session=;.*Max-Age=0/), expect.stringMatching(/^donasi_session=;.*Max-Age=0/)])
    expect((await html('/app', old)).status).toBe(302)
  })
})

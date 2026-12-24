import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import { PROJECT } from '@/app.config'
import { database, lockOf } from '@/server/db'
import type { Env } from '@/server/types'
import { renewSession, sessionCookie, sessionStatus } from './http'
import { PASSWORD, bootstrapAdmin, call, loginName } from '../../../tests/helpers'

// ProjectConfig `sessionDays`, whatever this project sets.
const own = PROJECT.sessionDays
beforeEach(() => { delete PROJECT.sessionDays })
afterEach(() => { if (own === undefined) delete PROJECT.sessionDays; else PROJECT.sessionDays = own })

const DAY = 86_400_000
const main = () => database(env)
const sql = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))
/** Days until the only session ends. */
const daysLeft = async () => (await sql(sql => sql.exec<{ expires_at: number }>('SELECT expires_at FROM auth_sessions').one().expires_at) - Date.now()) / DAY
const setDaysLeft = (days: number) => sql(sql => { sql.exec('UPDATE auth_sessions SET expires_at = ?', Date.now() + days * DAY) })
const login = () => call('/api/auth/login', { method: 'POST', body: { username: loginName('owner'), password: PASSWORD } })
/** The length of the session cookie a response sets, in days, or null when it sets none. */
const cookieDays = (response: Response) => {
  const found = response.headers.getSetCookie().find(value => value.includes('_session='))
  return found ? Number(/Max-Age=(\d+)/.exec(found)![1]) / 86_400 : null
}
const tokenOf = (cookie: string) => cookie.split('=')[1]!

describe('without ProjectConfig sessionDays', () => {
  it('ends a session 7 days after signing in, however much it is used, and writes nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await daysLeft()).toBeCloseTo(7, 2)
    expect(cookieDays(await login())).toBe(7)
    await sql(sql => { sql.exec('DELETE FROM auth_sessions WHERE rowid = (SELECT max(rowid) FROM auth_sessions)') })
    await setDaysLeft(0.5)
    for (const path of ['/app/notes', '/api/auth/me', '/api/admin/settings']) {
      const response = await call(path, { cookie })
      expect(response.status, path).toBe(200)
      expect(cookieDays(response), path).toBeNull()
    }
    expect(await main().authStatus(tokenOf(cookie))).not.toHaveProperty('renew')
    await main().authRenewSession(tokenOf(cookie))
    expect(await daysLeft()).toBeCloseTo(0.5, 2)
  })
})

describe('with ProjectConfig sessionDays', () => {
  beforeEach(() => { PROJECT.sessionDays = 30 })

  it('gives a new session and its cookie that length', async () => {
    await bootstrapAdmin()
    expect(await daysLeft()).toBeCloseTo(30, 2)
    expect(cookieDays(await login())).toBe(30)
  })

  it.each(['/app/notes', '/api/auth/me', '/api/admin/settings'])('renews the row and the cookie together once a tenth has passed (%s)', async (path) => {
    const { cookie } = await bootstrapAdmin()
    await setDaysLeft(27.1)
    expect(cookieDays(await call(path, { cookie }))).toBeNull()
    expect(await daysLeft()).toBeCloseTo(27.1, 2)
    await setDaysLeft(26.9)
    const renewed = await call(path, { cookie })
    expect(renewed.status).toBe(200)
    expect(cookieDays(renewed)).toBe(30)
    expect(renewed.headers.getSetCookie()[0]).toContain(cookie)
    await vi.waitFor(async () => expect(await daysLeft()).toBeCloseTo(30, 2))
    // Rarely: the next request changes nothing.
    expect(cookieDays(await call(path, { cookie }))).toBeNull()
  })

  it('does not tell the browser that a session is due', async () => {
    const { cookie } = await bootstrapAdmin()
    await setDaysLeft(1)
    expect(await (await call('/api/auth/me', { cookie })).json()).not.toHaveProperty('renew')
  })

  it('does not bring back an expired session, a signed-out one, or a deactivated account', async () => {
    const { cookie, user } = await bootstrapAdmin()
    await setDaysLeft(-0.01)
    const response = await call('/api/auth/me', { cookie })
    expect(await response.json()).toMatchObject({ user: null })
    expect(cookieDays(response)).toBeNull()
    await main().authRenewSession(tokenOf(cookie))
    expect(await daysLeft()).toBeLessThan(0)
    await setDaysLeft(1)
    await sql(sql => { sql.exec('UPDATE users SET active = 0 WHERE id = ?', user.id) })
    await main().authRenewSession(tokenOf(cookie))
    expect(await daysLeft()).toBeCloseTo(1, 2)
    for (const token of [null, 'x', '0'.repeat(64)]) await main().authRenewSession(token)
    expect(await daysLeft()).toBeCloseTo(1, 2)
  })

  it('lets signing out win over a renewal', async () => {
    const { cookie } = await bootstrapAdmin()
    await setDaysLeft(1)
    expect(cookieDays(await call('/api/auth/logout', { method: 'POST', cookie, body: {} }))).toBe(0)
  })

  it('answers at once while a backup holds the write lock, and renews later', async () => {
    const { cookie } = await bootstrapAdmin()
    await setDaysLeft(1)
    const held = await runInDurableObject(main(), instance => lockOf(instance).acquire())
    if ('error' in held) throw new Error(held.error)
    expect((await call('/api/auth/me', { cookie })).status).toBe(200)
    expect(await daysLeft()).toBeCloseTo(1, 2)
    await runInDurableObject(main(), () => held.release())
    await vi.waitFor(async () => expect(await daysLeft()).toBeCloseTo(30, 2))
  })

  it('leaves out a response that cannot carry the cookie: one a shared cache may keep, or one that sets its own', async () => {
    const { cookie } = await bootstrapAdmin()
    await setDaysLeft(1)
    const waiting: Promise<unknown>[] = []
    const ctx = { waitUntil: (promise: Promise<unknown>) => { waiting.push(promise) }, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext
    const app = new Hono<Env>()
    app.use(async (c, next) => { await sessionStatus(c); await next(); renewSession(c) })
    app.get('/cached', () => new Response('x', { headers: { 'Cache-Control': 'public, max-age=60' } }))
    app.get('/switch', c => { sessionCookie(c, 'b'.repeat(64)); return c.text('x') })
    app.get('/raw', () => new Response('x'))
    const get = (path: string) => app.request(`http://example.com${path}`, { headers: { Cookie: cookie } }, env, ctx)
    expect(cookieDays(await get('/cached'))).toBeNull()
    const switched = (await get('/switch')).headers.getSetCookie()
    expect(switched).toHaveLength(1)
    expect(switched[0]).toContain('b'.repeat(64))
    expect(waiting).toHaveLength(0)
    expect(cookieDays(await get('/raw'))).toBe(30)
    await Promise.all(waiting)
    expect(await daysLeft()).toBeCloseTo(30, 2)
  })
})

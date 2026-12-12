import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call, cookieOf, ORIGIN } from '../../../tests/helpers'
import type { Screen, ScreenState, Snapshot } from './contract'

const inDb = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(database(env), (_, state) => callback(state.storage.sql))
const state = async (screen: string) => (await (await call('/api/tv/state', { cookie: screen })).json<ScreenState>())
const snapshot = (screen: string, headers: Record<string, string> = {}) => call('/api/tv/snapshot', { cookie: screen, headers })
const socket = (screen: string, origin = ORIGIN) => call('/api/tv/live', { cookie: screen, headers: { Upgrade: 'websocket', Origin: origin } })

/** A TV that asked for a code: its cookie and the code it shows. */
async function newTv(ip = '203.0.113.7') {
  const response = await call('/api/tv/pair', { method: 'POST', body: {}, ip })
  expect(response.status).toBe(200)
  const { code } = await response.json<{ code: string }>()
  return { screen: cookieOf(response), code }
}

/** A paired TV and the admin cookie that paired it. */
async function pairedTv(name = 'TV utama') {
  const { cookie } = await bootstrapAdmin()
  const tv = await newTv()
  const approved = await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code: tv.code, name } })
  expect(approved.status).toBe(201)
  const { screens } = await approved.json<{ screens: Screen[] }>()
  return { cookie, screen: tv.screen, id: screens[0].id }
}

describe('pairing a screen', () => {
  it('gives the TV an httpOnly secret and a six-digit code, and pairs it once approved', async () => {
    const response = await call('/api/tv/pair', { method: 'POST', body: {} })
    expect(response.headers.get('set-cookie')).toMatch(/^mizwala_screen=[a-f0-9]{64};.*HttpOnly/i)
    const { code, expiresAt } = await response.json<{ code: string; expiresAt: string }>()
    expect(code).toMatch(/^\d{6}$/)
    expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(9 * 60_000)
    const screen = cookieOf(response)
    expect(await state(screen)).toEqual({ status: 'pending', code, expiresAt })
    expect(await state('')).toEqual({ status: 'new' })
    expect((await snapshot(screen)).status).toBe(401)

    const { cookie } = await bootstrapAdmin()
    const approved = await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code: `${code.slice(0, 3)} ${code.slice(3)}`, name: '  TV   utama ' } })
    expect(approved.status).toBe(201)
    expect((await approved.json<{ screens: Screen[] }>()).screens).toMatchObject([{ name: 'TV utama', revoked: false, lastSeenAt: null, upToDate: false }])
    expect(await state(screen)).toEqual({ status: 'paired', name: 'TV utama' })
    expect((await snapshot(screen)).status).toBe(200)
  })

  it('uses a code once and refuses an expired one', async () => {
    const { cookie } = await bootstrapAdmin()
    const approve = (code: string) => call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name: 'TV' } })
    const first = await newTv()
    expect((await approve(first.code)).status).toBe(201)
    expect((await approve(first.code)).status).toBe(404)

    const late = await newTv()
    await inDb(sql => sql.exec("UPDATE mizwala_pairings SET expires_at = '2000-01-01T00:00:00.000Z'"))
    const refused = await approve(late.code)
    expect(refused.status).toBe(404)
    expect((await refused.json<{ error: string }>()).error).toMatch(/kedaluwarsa/)
    expect(await state(late.screen)).toEqual({ status: 'new' })
    expect((await approve('12345')).status).toBe(400)
  })

  it('limits code requests per client', async () => {
    for (let i = 0; i < 10; i++) expect((await call('/api/tv/pair', { method: 'POST', body: {}, ip: '198.51.100.9' })).status).toBe(200)
    expect((await call('/api/tv/pair', { method: 'POST', body: {}, ip: '198.51.100.9' })).status).toBe(429)
    expect((await call('/api/tv/pair', { method: 'POST', body: {}, ip: '198.51.100.10' })).status).toBe(200)
  })

  it('lets only admins list and approve screens', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie)
    expect((await call('/api/admin/mizwala/screens', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/mizwala/screens', { method: 'POST', cookie: member, body: { code: '123456', name: 'TV' } })).status).toBe(403)
  })
})

describe('screen management', () => {
  it('renames, revokes (401 for the TV, which can pair again), and removes only revoked screens', async () => {
    const { cookie, screen, id } = await pairedTv()
    const patch = (body: unknown) => call(`/api/admin/mizwala/screens/${id}`, { method: 'PATCH', cookie, body })
    expect((await (await patch({ name: 'TV teras' })).json<{ screens: Screen[] }>()).screens[0].name).toBe('TV teras')
    expect((await patch({ name: '' })).status).toBe(400)
    expect((await call(`/api/admin/mizwala/screens/${id}`, { method: 'DELETE', cookie })).status).toBe(404)
    expect((await (await patch({ revoked: true })).json<{ screens: Screen[] }>()).screens[0].revoked).toBe(true)
    expect((await snapshot(screen)).status).toBe(401)
    expect(await state(screen)).toEqual({ status: 'new' })
    expect((await call(`/api/admin/mizwala/screens/${id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call('/api/admin/mizwala/screens/999', { method: 'PATCH', cookie, body: { name: 'X' } })).status).toBe(404)
  })
})

describe('snapshot', () => {
  it('has a stable version, answers 304 for it, and changes after a write', async () => {
    const { cookie, screen } = await pairedTv()
    const first = await snapshot(screen)
    const etag = first.headers.get('ETag')!
    expect(etag).toMatch(/^"[a-f0-9]{64}"$/)
    expect(first.headers.get('set-cookie')).toMatch(/^mizwala_screen=/)
    const body = await first.json<Snapshot>()
    expect(body).toMatchObject({ monthStarts: [], agenda: [], schedule: [] })
    expect(body.settings['mizwala.method']).toBe('kemenag')
    expect((await snapshot(screen)).headers.get('ETag')).toBe(etag)
    expect((await snapshot(screen, { 'If-None-Match': etag })).status).toBe(304)

    await call('/api/admin/mizwala/agenda', { method: 'POST', cookie, body: { date: '2026-12-20', name: 'Tabligh akbar' } })
    const changed = await snapshot(screen, { 'If-None-Match': etag })
    expect(changed.status).toBe(200)
    expect(changed.headers.get('ETag')).not.toBe(etag)
    expect((await changed.json<Snapshot>()).agenda).toEqual([{ date: '2026-12-20', name: 'Tabligh akbar' }])
  })

  it('records what the TV reports, so Layar shows whether it is current', async () => {
    const { cookie, screen } = await pairedTv()
    const etag = (await snapshot(screen)).headers.get('ETag')!
    await snapshot(screen, { 'If-None-Match': etag, 'X-Mizwala-Applied': etag, 'X-Mizwala-Storage': '5000000000', 'X-Mizwala-App': 'tv-3' })
    const list = async () => (await (await call('/api/admin/mizwala/screens', { cookie })).json<{ screens: Screen[] }>()).screens[0]
    expect(await list()).toMatchObject({ upToDate: true, storageFree: 5_000_000_000, appVersion: 'tv-3' })
    expect((await list()).lastSeenAt).not.toBeNull()
    await call('/api/admin/settings/sholat', { method: 'PUT', cookie, body: { changes: { 'mizwala.ihtiyat': 4 } } })
    expect((await list()).upToDate).toBe(false)
  })
})

describe('screen socket', () => {
  it('refuses unpaired screens and other origins', async () => {
    expect((await socket('')).status).toBe(401)
    const { screen } = await pairedTv()
    expect((await socket(screen, 'https://untrusted.example')).status).toBe(403)
  })

  it('says "changed" after a settings write, and closes with 4001 when the screen is revoked', async () => {
    const { cookie, screen, id } = await pairedTv()
    const response = await socket(screen)
    expect(response.status).toBe(101)
    const ws = response.webSocket!
    ws.accept()
    const message = Promise.withResolvers<string>()
    ws.addEventListener('message', event => message.resolve(String(event.data)), { once: true })
    expect((await call('/api/admin/settings/sholat', { method: 'PUT', cookie, body: { changes: { 'mizwala.ihtiyat': 3 } } })).status).toBe(200)
    expect(await message.promise).toBe('changed')

    const closed = Promise.withResolvers<number>()
    ws.addEventListener('close', event => closed.resolve(event.code), { once: true })
    await call(`/api/admin/mizwala/screens/${id}`, { method: 'PATCH', cookie, body: { revoked: true } })
    expect(await closed.promise).toBe(4001)
  })
})

describe('stored snapshot on the TV', () => {
  it('keeps only a well-formed snapshot', async () => {
    const { parseStored } = await import('./tv/sync')
    const data = { settings: {}, monthStarts: [], agenda: [], schedule: [] }
    expect(parseStored(JSON.stringify({ etag: '"a"', data }))).toEqual({ etag: '"a"', data })
    for (const raw of [null, '', '{', JSON.stringify({ data }), JSON.stringify({ etag: '"a"', data: { ...data, schedule: null } })]) expect(parseStored(raw)).toBeNull()
  })
})

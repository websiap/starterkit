// Connecting, checking, reconnecting, and removing a site through the API, against a fake site that checks
// signatures as the connector does (wordpress/jagawp-connector/includes/protocol.php).
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call, cookieOf, secretOf } from '../../../tests/helpers'
import type { EnrollTicket, RemoveResult, Site } from './contract'

const HOME = 'https://wp.example.com'
const AJAX = `${HOME}/wp-admin/admin-ajax.php`

const main = () => env.DB.get(env.DB.idFromName('main'))
const raw = <T>(query: string, ...params: unknown[]) =>
  runInDurableObject(main(), (_, state) => state.storage.sql.exec(query, ...params).toArray() as T[])

/** Runs the queue until it is empty, without waiting for jobs scheduled later (the ping 3 s after an enrolment). */
async function drain() {
  for (let i = 0; i < 20; i++) {
    await raw("UPDATE sit_jobs SET run_at = '2000-01-01T00:00:00.000Z' WHERE status = 'queued'")
    await runDurableObjectAlarm(main())
    if (!(await raw("SELECT id FROM sit_jobs WHERE status IN ('queued', 'running')")).length) return
  }
  throw new Error('the queue did not empty')
}

/** What a connection code carries. */
function decode(code: string) {
  const json = atob(code.slice('jagawp1.'.length).replace(/-/g, '+').replace(/_/g, '/'))
  return JSON.parse(json) as { v: number; d: string; s: number; k: string; t: string }
}

type Mode = 'ok' | 'unreachable' | 'timeout' | 'firewall' | 'inactive' | 'error'

/** A WordPress site with the connector. Only commands signed for `key` and `site` pass; `forget` drops the key. */
function fakeSite(host = 'wp.example.com') {
  const site = { key: null as string | null, id: 0, mode: 'ok' as Mode, actions: [] as string[] }
  const original = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.host !== host) return original(input, init)
    if (site.mode === 'unreachable') throw new TypeError('Network connection lost.')
    if (site.mode === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    if (site.mode === 'firewall') return new Response('<html>Blocked</html>', { status: 403 })
    if (site.mode === 'inactive') return new Response('0', { status: 400 })
    if (site.mode === 'error') return new Response('Fatal error', { status: 500 })
    const form = new URLSearchParams(init?.body as URLSearchParams)
    const refuse = (reason: string) => Response.json({ ok: false, error: 'refused', reason }, { status: 403 })
    if (!site.key) return refuse('not_connected')
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(site.key), c => c.charCodeAt(0)), 'Ed25519', false, ['verify'])
    const payload = form.get('payload') ?? ''
    const sig = Uint8Array.from(atob(form.get('sig') ?? ''), c => c.charCodeAt(0))
    if (!await crypto.subtle.verify('Ed25519', key, sig, new TextEncoder().encode(payload))) return refuse('signature')
    const command = JSON.parse(payload) as { site: number; action: string }
    if (command.site !== site.id) return refuse('site')
    site.actions.push(command.action)
    if (command.action === 'forget') site.key = null
    return Response.json({ ok: true, wp: '7.2', php: '8.3.0', connector: '0.1.0' })
  })
  return site
}

afterEach(() => { vi.restoreAllMocks() })

async function member(admin: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'anggota', password: secretOf('member'), role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'anggota', password: secretOf('member') } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf('member'), newPassword: secretOf('member', 'Permanent-member-123!') } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'anggota', password: secretOf('member', 'Permanent-member-123!') } }))
}

async function addSite(cookie: string, name = 'Zaduna') {
  const response = await call('/api/sites', { method: 'POST', cookie, body: { name } })
  expect(response.status).toBe(201)
  return response.json<EnrollTicket>()
}

/** What the connector sends; no session. */
const enroll = (code: string, over: Record<string, unknown> = {}) => {
  const { s, t } = decode(code)
  return call('/api/connector/enroll', { method: 'POST', body: { token: t, site: s, home_url: HOME, ajax_url: AJAX, user: 'admin', wp: '7.2', php: '8.3.0', connector: '0.1.0', ...over } })
}

/** Enrols as the connector would: the key is stored only on success. Then runs the ping the enrolment queued. */
async function connect(site: ReturnType<typeof fakeSite>, ticket: EnrollTicket) {
  const response = await enroll(ticket.code)
  expect(response.status).toBe(200)
  const { k, s } = decode(ticket.code)
  site.key = k
  site.id = s
  await drain()
}

const getSite = async (cookie: string, id: number) => (await call(`/api/sites/${id}`, { cookie })).json<Site>()
/** Coba lagi, then the queue: the site as it is after the check. */
async function ping(cookie: string, id: number) {
  const response = await call(`/api/sites/${id}/ping`, { method: 'POST', cookie })
  expect(response.status).toBe(202)
  await drain()
  return getSite(cookie, id)
}

describe('connecting a site (TC-01, TC-02)', () => {
  it('shows a code once, connects only after a signed ping, and refuses the code a second time', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const ticket = await addSite(cookie)
    expect(ticket.site.status).toBe('pending')
    expect(decode(ticket.code)).toMatchObject({ v: 1, d: 'http://example.com', s: ticket.site.id, k: ticket.site.public_key })
    expect(new Date(ticket.expires_at).getTime() - Date.now()).toBeGreaterThan(29 * 60_000)

    await connect(site, ticket)
    expect(site.actions).toEqual(['ping'])
    expect(await getSite(cookie, ticket.site.id)).toMatchObject({ status: 'connected', url: HOME, ajax_url: AJAX, login_user: 'admin', error: null })

    const again = await enroll(ticket.code)
    expect(again.status).toBe(400)
    expect(await again.json()).toEqual({ error: 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.' })
  })

  it('refuses a wrong or expired code with the same message', async () => {
    const { cookie } = await bootstrapAdmin()
    const ticket = await addSite(cookie)
    const wrong = await enroll(ticket.code, { token: 'f'.repeat(64) })
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toEqual({ error: 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.' })
    expect((await enroll(ticket.code, { site: ticket.site.id + 1 })).status).toBe(400)

    await raw("UPDATE sit_enrollments SET expires_at = '2000-01-01T00:00:00.000Z'")
    const expired = await enroll(ticket.code)
    expect(expired.status).toBe(400)
    expect(await expired.json()).toEqual({ error: 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.' })
    expect((await getSite(cookie, ticket.site.id)).url).toBeNull()
  })

  it('sets error with the reason when the site does not answer, and Coba lagi connects it later', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    site.mode = 'timeout'
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    expect(await getSite(cookie, ticket.site.id)).toMatchObject({ status: 'error', error: 'Waktu habis: situs tidak menjawab dalam 20 detik.' })

    const reasons: [Mode, string][] = [
      ['unreachable', 'Situs tidak bisa dihubungi. Periksa alamat dan DNS-nya.'],
      ['firewall', 'Diblokir firewall situs (HTTP 403).'],
      ['inactive', 'Connector Jagawp tidak aktif di situs ini.'],
      ['error', 'Situs mengalami galat (HTTP 500).'],
    ]
    for (const [mode, message] of reasons) {
      site.mode = mode
      expect(await ping(cookie, ticket.site.id)).toMatchObject({ status: 'error', error: message, busy: false })
    }
    site.mode = 'ok'
    site.key = null
    expect(await ping(cookie, ticket.site.id)).toMatchObject({ status: 'error', error: 'Connector Jagawp di situs belum terhubung. Hubungkan ulang situs.' })
    site.key = decode(ticket.code).k
    expect(await ping(cookie, ticket.site.id)).toMatchObject({ status: 'connected', error: null })

    const log = await raw<{ action: string; result: string; detail: string }>('SELECT action, result, detail FROM sit_activity WHERE site_id = ? ORDER BY id', ticket.site.id)
    expect(log[0]).toMatchObject({ action: 'Tambah situs', result: 'berhasil' })
    expect(log[1]).toMatchObject({ action: 'Hubungkan', result: 'gagal', detail: 'Waktu habis: situs tidak menjawab dalam 20 detik.' })
    expect(log.at(-1)).toMatchObject({ action: 'Periksa koneksi', result: 'berhasil' })
  })

  it('says a site that never enrolled is not connected yet, without calling anything', async () => {
    const { cookie } = await bootstrapAdmin()
    const network = vi.spyOn(globalThis, 'fetch')
    const ticket = await addSite(cookie)
    const response = await call(`/api/sites/${ticket.site.id}/ping`, { method: 'POST', cookie })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Situs belum terhubung. Tempel kode koneksi di WordPress situs.' })
    expect(await raw('SELECT id FROM sit_jobs')).toEqual([])
    expect(network).not.toHaveBeenCalled()
  })
})

describe('addresses (TC-03)', () => {
  it('refuses http, private addresses, and an address another site has', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const first = await addSite(cookie, 'Pertama')
    const second = await addSite(cookie, 'Kedua')
    const message = { error: 'Alamat situs harus HTTPS dan bisa dibuka dari internet.' }
    for (const over of [{ home_url: 'http://wp.example.com' }, { ajax_url: 'https://192.168.1.5/wp-admin/admin-ajax.php' }, { ajax_url: 'https://localhost/wp-admin/admin-ajax.php' }, { ajax_url: `${HOME}/other.php` }]) {
      const response = await enroll(second.code, over)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual(message)
    }
    await connect(site, first)
    const taken = await enroll(second.code, { home_url: `${HOME}/` })
    expect(taken.status).toBe(409)
    expect(await taken.json()).toEqual({ error: 'Situs ini sudah terhubung.' })
  })
})

describe('secrets (TC-04)', () => {
  it('keeps the private key and the token out of every answer and the activity log', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    const reconnect = await (await call(`/api/sites/${ticket.site.id}/code`, { method: 'POST', cookie })).json<EnrollTicket>()
    const [{ private_key_enc }] = await raw<{ private_key_enc: string }>('SELECT private_key_enc FROM sit_sites')
    const answers = JSON.stringify([
      await (await call('/api/sites', { cookie })).json(),
      await getSite(cookie, ticket.site.id),
      await ping(cookie, ticket.site.id),
    ])
    const log = JSON.stringify(await raw('SELECT * FROM sit_activity'))
    for (const secret of [private_key_enc, decode(ticket.code).t, decode(reconnect.code).t, ticket.code, reconnect.code]) {
      expect(answers).not.toContain(secret)
      expect(log).not.toContain(secret)
    }
    expect(answers).not.toContain('private_key')
  })
})

describe('reconnecting (TC-07)', () => {
  it('keeps the site and its history, keeps the old key until the new code is used, then only the new key works', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    const oldKey = site.key!

    const fresh = await (await call(`/api/sites/${ticket.site.id}/code`, { method: 'POST', cookie })).json<EnrollTicket>()
    expect(fresh.site.id).toBe(ticket.site.id)
    expect(decode(fresh.code).k).not.toBe(oldKey)
    // Until the connector uses the new code, the dashboard still signs with the key the site has.
    expect(await ping(cookie, ticket.site.id)).toMatchObject({ status: 'connected' })

    await connect(site, fresh)
    expect(await getSite(cookie, ticket.site.id)).toMatchObject({ status: 'connected', public_key: decode(fresh.code).k })
    site.key = oldKey
    expect(await ping(cookie, ticket.site.id)).toMatchObject({ status: 'error', error: 'Situs menolak tanda tangan perintah. Hubungkan ulang situs.' })

    const actions = (await raw<{ action: string }>('SELECT action FROM sit_activity WHERE site_id = ? ORDER BY id', ticket.site.id)).map(row => row.action)
    expect(actions).toEqual(['Tambah situs', 'Hubungkan', 'Hubungkan ulang', 'Periksa koneksi', 'Hubungkan', 'Periksa koneksi'])
  })
})

describe('removing (TC-08)', () => {
  it('tells a reachable connector to forget its key', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    const response = await call(`/api/sites/${ticket.site.id}`, { method: 'DELETE', cookie })
    expect(await response.json<RemoveResult>()).toEqual({ removed: true, forgotten: true })
    expect(site.actions).toEqual(['ping', 'forget'])
    expect(site.key).toBeNull()
    expect((await call(`/api/sites/${ticket.site.id}`, { cookie })).status).toBe(404)
  })

  it('removes an unreachable site anyway, says so, and keeps its activity', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    site.mode = 'unreachable'
    expect(await (await call(`/api/sites/${ticket.site.id}`, { method: 'DELETE', cookie })).json()).toEqual({ removed: true, forgotten: false })
    expect(await call('/api/sites', { cookie }).then(r => r.json())).toEqual([])
    const log = await raw<{ action: string; site_name: string; detail: string }>('SELECT action, site_name, detail FROM sit_activity WHERE site_id = ? ORDER BY id', ticket.site.id)
    expect(log.at(-1)).toEqual({ action: 'Hapus situs', site_name: 'Zaduna', detail: 'Connector tidak bisa dihubungi; kuncinya tetap ada di situs.' })
    expect(await raw('SELECT * FROM sit_enrollments')).toEqual([])
  })
})

describe('access (TC-19)', () => {
  it('gives a member no site: every site answers 404 and nothing can be started', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const ticket = await addSite(admin)
    const network = vi.spyOn(globalThis, 'fetch')
    const cookie = await member(admin)
    expect(await (await call('/api/sites', { cookie })).json()).toEqual([])
    for (const [method, path] of [['GET', ''], ['DELETE', ''], ['POST', '/ping'], ['POST', '/code']] as const) {
      const response = await call(`/api/sites/${ticket.site.id}${path}`, { method, cookie })
      expect(response.status, `${method} ${path}`).toBe(404)
      expect(await response.json()).toEqual({ error: 'Situs tidak ditemukan.' })
    }
    expect((await call('/api/sites', { method: 'POST', cookie, body: { name: 'Lain' } })).status).toBe(404)
    expect(network).not.toHaveBeenCalled()
    expect(await raw('SELECT id FROM sit_sites')).toHaveLength(1)
    expect(await raw('SELECT id FROM sit_jobs')).toEqual([])
  })

  it('needs a session for the sites API but not for the connector’s enrolment', async () => {
    expect((await call('/api/sites')).status).toBe(401)
    expect((await call('/api/connector/enroll', { method: 'POST', body: {} })).status).toBe(400)
  })
})

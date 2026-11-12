import { runDurableObjectAlarm } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { gobizConfig } from '@/features/gobiz/server'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'
import { connectOutlet, external, inMain, setupMerchant } from './bridge'

afterEach(() => { vi.restoreAllMocks() })
const main = () => env.DB.get(env.DB.idFromName('main'))
const save = (cookie: string, changes: Record<string, unknown>) => call('/api/admin/settings/gobiz', { method: 'PUT', cookie, body: { changes } })
const config = () => inMain(sql => gobizConfig(sql))

const DEFAULTS = { appVersion: 'platform-v3.128.0-a941d748', authBase: 'https://api.gobiz.co.id' }
const SAVED = { 'gobiz.appVersion': 'platform-v9.9.9-test', 'gobiz.authBase': 'https://portal.example.test' }

/** A GoBiz portal that answers on any host and records the auth calls it receives. */
function portal() {
  const state = { auth: [] as { host: string; path: string; appVersion: string | null }[], dataCalls: 0 }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.pathname.startsWith('/goid/')) {
      state.auth.push({ host: url.host, path: url.pathname, appVersion: request.headers.get('X-AppVersion') })
      if (url.pathname === '/goid/login/request') {
        const body = await request.json<Record<string, unknown>>()
        return 'phone_number' in body
          ? json({ data: { otp_token: 'otp-token-1', otp_expires_in: 720, otp_length: 4, next_state: { state: 'sms', destination: '', timer_in_seconds: 120 } }, success: true, errors: [] }, 201)
          : json({ data: {}, success: true, errors: [] }, 201)
      }
      return json({ access_token: 'access-2', refresh_token: 'refresh-2' })
    }
    if (url.pathname === '/v1/merchants/search') return json({ hits: [{ id: 'G123456789', name: 'Warung Barokah' }] })
    if (url.host === 'api.gojekapi.com') {
      state.dataCalls++
      return request.headers.get('Authorization') === 'Bearer access-2' ? json({ transactions: [], total: 0 }) : json({}, 401)
    }
    return new Response(null, { status: 204 })
  })
  return state
}

describe('GoBiz portal settings', () => {
  it('start with the values the app used to take from wrangler.jsonc', async () => {
    expect(await config()).toEqual(DEFAULTS)
  })

  it('are saved from /admin/settings and read back, with a trailing slash removed from the host', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await save(cookie, { ...SAVED, 'gobiz.authBase': 'https://portal.example.test/' })).status).toBe(200)
    expect(await config()).toEqual({ appVersion: 'platform-v9.9.9-test', authBase: 'https://portal.example.test' })
  })

  it('reject a host that is not an https URL and an app version that cannot be a header value, and save nothing from that request', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const changes of [
      { 'gobiz.authBase': 'not a url' }, { 'gobiz.authBase': 'http://api.gobiz.co.id' }, { 'gobiz.authBase': 'ftp://files.example.com' }, { 'gobiz.authBase': '' },
      { 'gobiz.appVersion': '' }, { 'gobiz.appVersion': 'has space' }, { 'gobiz.appVersion': 'line\nbreak' }, { 'gobiz.appVersion': 'x'.repeat(101) },
    ]) expect((await save(cookie, { 'gobiz.appVersion': 'platform-v1', ...changes })).status, JSON.stringify(changes)).toBe(422)
    expect(await config()).toEqual(DEFAULTS)
  })

  it('can be changed by an admin only', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'bob', password: PASSWORD, role: 'member' } })
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const bob = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'Permanent-member-123!' } }))
    expect((await save(bob, SAVED)).status).toBe(403)
    expect(await config()).toEqual(DEFAULTS)
  })
})

describe('where the settings are used', () => {
  const login = (cookie: string, merchantId: string) =>
    call(`/api/admin/merchants/${merchantId}/gobiz/login`, { method: 'POST', cookie, body: { email: 'owner@shop.example', password: 'rahasia-gobiz' } })

  it('password login goes to the default host with the default app version until settings are saved', async () => {
    const gobiz = portal()
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie, { outlet: null })
    expect((await login(cookie, merchant.id)).status).toBe(200)
    expect(gobiz.auth.length).toBeGreaterThan(0)
    for (const call of gobiz.auth) expect(call).toMatchObject({ host: 'api.gobiz.co.id', appVersion: DEFAULTS.appVersion })
  })

  it('password login follows the saved host and app version, from the next request on', async () => {
    const gobiz = portal()
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie, { outlet: null })
    await login(cookie, merchant.id)
    gobiz.auth.length = 0
    await save(cookie, SAVED)
    expect((await login(cookie, merchant.id)).status).toBe(200)
    expect(gobiz.auth.map(entry => entry.path)).toEqual(['/goid/login/request', '/goid/token'])
    for (const entry of gobiz.auth) expect(entry).toMatchObject({ host: 'portal.example.test', appVersion: 'platform-v9.9.9-test' })
  })

  it('the OTP request follows the saved host and app version too', async () => {
    const gobiz = portal()
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie, { outlet: null })
    await save(cookie, SAVED)
    const sent = await call(`/api/admin/merchants/${merchant.id}/gobiz/otp`, { method: 'POST', cookie, body: { phone: '081234567890' } })
    expect(sent.status).toBe(200)
    expect(gobiz.auth).toEqual([{ host: 'portal.example.test', path: '/goid/login/request', appVersion: 'platform-v9.9.9-test' }])
  })

  it('the poller refreshes an expired session through the saved host and app version', async () => {
    const gobiz = portal()
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie, { outlet: null })
    await connectOutlet(merchant.id, 'G123456789') // sealed access-1, refresh-1: the fake portal rejects access-1
    await save(cookie, SAVED)
    const created = await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 86500, label: 'Order' } })
    expect(created.status).toBe(201)
    await runDurableObjectAlarm(main())
    expect(gobiz.auth).toEqual([{ host: 'portal.example.test', path: '/goid/token', appVersion: 'platform-v9.9.9-test' }])
  })
})

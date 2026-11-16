import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiCredentials, CallbackSecret } from '@/features/gb/merchants/contract'
import { expireSession, storeTokens } from '@/features/gb/gobiz/server'
import type { ApiInvoice } from '@/features/gb/invoices/contract'
import { normalizePhone, type GobizConnection, type OtpSent } from '@/features/gb/gobiz/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { STATIC_QRIS, external, inMain, memberSession, setupMerchant } from './testing'

const main = () => env.DB.get(env.DB.idFromName('main'))
const alarmAt = () => runInDurableObject(main(), (_, state) => state.storage.getAlarm())
afterEach(() => { vi.restoreAllMocks() })

type Tx = { id: string; gross_amount: number; transaction_status: string; transaction_time: string; settlement_time?: string }

/** A fake GoBiz portal behind the global fetch. Anything else (callback URLs) answers 200. */
function fakeGobiz({ password = 'rahasia-gobiz', outlets = [{ id: 'G123456789', name: 'Warung Barokah' }, { id: 'G222222222', name: 'Cabang Dua' }] } = {}) {
  const state = {
    access: new Set(['access-1']), refresh: 'refresh-1' as string | null, issued: 1, transactions: [] as Tx[], outlets, analytics: [] as URL[], logins: 0, refreshes: 0,
    callbacks: [] as { url: string; body: string; headers: Headers }[],
    /** OTP requests as GoBiz received them, and the code it "sent" for each otp_token. */
    otpRequests: [] as { body: Record<string, unknown>; device: string | null }[], otpCodes: new Map<string, string>(), otpExchanges: [] as { body: Record<string, unknown>; device: string | null }[],
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    const bearer = request.headers.get('Authorization')?.replace(/^Bearer ?/, '') ?? ''
    if (url.host === 'api.gobiz.co.id' && url.pathname === '/goid/login/request') {
      const body = await request.json<Record<string, unknown>>()
      if (!('phone_number' in body)) return json({ data: {}, success: true, errors: [] }, 201)
      state.otpRequests.push({ body, device: request.headers.get('x-uniqueid') })
      const otpToken = `otp-token-${state.otpRequests.length}`
      state.otpCodes.set(otpToken, '4321')
      return json({ data: { otp_token: otpToken, otp_expires_in: 720, otp_length: 4, next_state: { state: 'sms', destination: '', timer_in_seconds: 120 } }, success: true, errors: [] }, 201)
    }
    if (url.host === 'api.gobiz.co.id' && url.pathname === '/goid/token') {
      const body = await request.json<{ grant_type: string; data: { email?: string; password?: string; refresh_token?: string; otp?: string; otp_token?: string } }>()
      if (body.grant_type === 'otp') {
        state.otpExchanges.push({ body: body as unknown as Record<string, unknown>, device: request.headers.get('x-uniqueid') })
        if (state.otpCodes.get(body.data.otp_token ?? '') !== body.data.otp) return json({ errors: [{ message: 'Kode OTP salah' }] }, 401)
      } else if (body.grant_type === 'password') {
        state.logins++
        if (body.data.password !== password) return json({ errors: [{ message: 'Email atau kata sandi salah' }] }, 401)
      } else {
        state.refreshes++
        if (!state.refresh || body.data.refresh_token !== state.refresh) return json({ errors: [{ message: 'invalid_grant' }] }, 401)
      }
      state.issued++
      state.access = new Set([`access-${state.issued}`])
      state.refresh = `refresh-${state.issued}`
      return json({ access_token: `access-${state.issued}`, refresh_token: state.refresh })
    }
    if (url.host === 'api.gobiz.co.id' && url.pathname === '/v1/merchants/search') return state.access.has(bearer) ? json({ hits: state.outlets }) : json({}, 401)
    if (url.host === 'api.gojekapi.com') {
      if (!state.access.has(bearer)) return json({}, 401)
      state.analytics.push(url)
      return json({ transactions: state.transactions, total: state.transactions.length })
    }
    state.callbacks.push({ url: request.url, body: await request.text(), headers: request.headers })
    return new Response(null, { status: 204 })
  })
  return state
}

async function invoice(credentials: ApiCredentials, amount = 86500) {
  const response = await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount, label: `Order ${amount}` } })
  return (await response.json<{ data: ApiInvoice & { code?: string } }>()).data
}
const read = async (credentials: ApiCredentials, id: string) =>
  (await (await external(credentials, 'GET', `/api/v1/external/invoices/${id}`)).json<{ data: ApiInvoice }>()).data
const iso = (ms: number) => new Date(ms).toISOString()

describe('connecting GoBiz from the dashboard', () => {
  it('logs in, lists outlets, stores only sealed tokens, and lets the owner choose an outlet', async () => {
    const gobiz = fakeGobiz()
    const { cookie } = await bootstrapAdmin()
    await setupMerchant(cookie, { outlet: null })
    expect(await (await call(`/api/admin/gobiz`, { cookie })).json()).toEqual({ connection: null, outlet_id: null, outlet_name: null, qris_payload: null })
    expect((await call(`/api/admin/gobiz`, { method: 'PUT', cookie, body: { outlet_id: 'G123456789' } })).status).toBe(409)

    const wrong = await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'Owner@Shop.example', password: 'salah' } })
    expect(wrong.status).toBe(502)
    expect((await wrong.json<{ error: string }>()).error).toContain('Email atau kata sandi salah')

    const login = await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'Owner@Shop.example', password: 'rahasia-gobiz' } })
    expect(login.status).toBe(200)
    const { connection } = await login.json<{ connection: GobizConnection }>()
    expect(connection).toMatchObject({ account: 'owner@shop.example', status: 'active', last_error: null, outlets: gobiz.outlets })
    const stored = await inMain(sql => JSON.stringify(sql.exec('SELECT * FROM gb_gobiz_sessions').toArray()))
    for (const secret of ['rahasia-gobiz', 'access-2', 'refresh-2']) expect(stored).not.toContain(secret)

    expect((await call(`/api/admin/gobiz`, { method: 'PUT', cookie, body: { outlet_id: 'G999' } })).status).toBe(400)
    const chosen = await call(`/api/admin/gobiz`, { method: 'PUT', cookie, body: { outlet_id: 'G222222222' } })
    expect(await chosen.json()).toMatchObject({ outlet_id: 'G222222222', outlet_name: 'Cabang Dua', connection: { status: 'active' } })
  })

  it('chooses the outlet by itself when the account has only one', async () => {
    const gobiz = fakeGobiz()
    gobiz.outlets = [{ id: 'G777777777', name: 'Satu-satunya' }]
    const { cookie } = await bootstrapAdmin()
    const login = await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'owner@shop.example', password: 'rahasia-gobiz' } })
    expect(await login.json()).toMatchObject({ outlet_id: 'G777777777', outlet_name: 'Satu-satunya', connection: { status: 'active' } })
  })

  it('keeps one QRIS payload for the whole bridge, validated, and still there after disconnecting', async () => {
    fakeGobiz()
    const { cookie, user } = await bootstrapAdmin()
    const put = (qris_payload: unknown, as = cookie) => call(`/api/admin/gobiz/qris`, { method: 'PUT', cookie: as, body: { qris_payload } })
    expect((await put(STATIC_QRIS.slice(0, -2))).status).toBe(400)
    expect((await put(7)).status).toBe(400)
    expect(await (await put(`  ${STATIC_QRIS}  `)).json()).toMatchObject({ qris_payload: STATIC_QRIS })
    await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'owner@shop.example', password: 'rahasia-gobiz' } })
    expect((await call(`/api/admin/gobiz`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await (await call(`/api/admin/gobiz`, { cookie })).json()).toMatchObject({ connection: null, outlet_id: null, qris_payload: STATIC_QRIS })
    expect(await (await put('')).json()).toMatchObject({ qris_payload: null })
    expect(user.role).toBe('admin')
  })

  it('is for admins only', async () => {
    fakeGobiz()
    const { cookie: admin } = await bootstrapAdmin()
    const member = await memberSession(admin)
    expect((await call('/api/admin/gobiz')).status).toBe(401)
    for (const [method, path] of [['GET', ''], ['PUT', ''], ['DELETE', ''], ['PUT', '/qris'], ['POST', '/login'], ['POST', '/otp'], ['POST', '/otp/verify']] as const) {
      expect((await call(`/api/admin/gobiz${path}`, { method, cookie: member, body: method === 'GET' ? undefined : {} })).status).toBe(403)
    }
  })

  it('clears the outlet when another account logs in, and on disconnect', async () => {
    const gobiz = fakeGobiz()
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie)
    expect((await invoice(credentials)).status).toBe('pending')
    gobiz.outlets = [{ id: 'G555555555', name: 'Lain' }, { id: 'G666666666', name: 'Lain Lagi' }]
    await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'other@shop.example', password: 'rahasia-gobiz' } })
    expect(await (await call(`/api/admin/gobiz`, { cookie })).json()).toMatchObject({ outlet_id: null, connection: { status: 'active' } })
    expect((await invoice(credentials)).code).toBe('gobiz_offline')

    await call(`/api/admin/gobiz`, { method: 'PUT', cookie, body: { outlet_id: 'G555555555' } })
    expect((await call(`/api/admin/gobiz`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await (await call(`/api/admin/gobiz`, { cookie })).json()).toMatchObject({ outlet_id: null, connection: null })
  })

  it('limits login attempts', async () => {
    fakeGobiz()
    const { cookie } = await bootstrapAdmin()
    for (let i = 0; i < 5; i++) await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'a@b.co', password: 'x' } })
    expect((await call(`/api/admin/gobiz/login`, { method: 'POST', cookie, body: { email: 'a@b.co', password: 'x' } })).status).toBe(429)
  })
})

describe('OTP login', () => {
  it('normalizes phone numbers to the bare national format the portal sends', () => {
    for (const input of ['081234567890', '+6281234567890', '6281234567890', '0812-3456-7890', '(0812) 3456 7890', '81234567890']) expect(normalizePhone(input)).toBe('81234567890')
    for (const input of ['', 'abc', '0812', '+62']) expect(normalizePhone(input)).toBeNull()
  })

  it('sends a code, keeps the otp_token on the server, and logs in with the code', async () => {
    const gobiz = fakeGobiz()
    const { cookie } = await bootstrapAdmin()
    await setupMerchant(cookie, { outlet: null })
    const before = Date.now()
    const response = await call(`/api/admin/gobiz/otp`, { method: 'POST', cookie, body: { phone: '0812-3456-7890' } })
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).not.toContain('otp-token')
    const sent = JSON.parse(text) as OtpSent
    expect(sent).toMatchObject({ phone: '+62 812•••7890', length: 4 })
    expect(sent.expires_at - before).toBeGreaterThanOrEqual(720_000)
    expect(sent.resend_at! - before).toBeGreaterThanOrEqual(120_000)
    expect(gobiz.otpRequests[0]!.body).toEqual({ client_id: 'go-biz-web-new', phone_number: '81234567890', country_code: '62' })
    expect(await inMain(sql => JSON.stringify(sql.exec('SELECT * FROM gb_gobiz_otp').toArray()))).not.toContain('otp-token')

    const wrong = await call(`/api/admin/gobiz/otp/verify`, { method: 'POST', cookie, body: { otp: '0000' } })
    expect(wrong.status).toBe(502)
    expect((await wrong.json<{ error: string }>()).error).toContain('Kode OTP salah')

    const right = await call(`/api/admin/gobiz/otp/verify`, { method: 'POST', cookie, body: { otp: '4321' } })
    expect(right.status).toBe(200)
    expect((await right.json<{ connection: GobizConnection }>()).connection).toMatchObject({ account: '+62 812•••7890', status: 'active', outlets: gobiz.outlets })
    // The token exchange reuses the request's device id, as the portal does within one login.
    expect(gobiz.otpExchanges.at(-1)!.body).toEqual({ client_id: 'go-biz-web-new', grant_type: 'otp', data: { otp: '4321', otp_token: 'otp-token-1' } })
    expect(gobiz.otpExchanges.every(exchange => exchange.device === gobiz.otpRequests[0]!.device)).toBe(true)
    expect(await inMain(sql => sql.exec('SELECT count(*) AS n FROM gb_gobiz_otp').one().n)).toBe(0)
    expect((await call(`/api/admin/gobiz/otp/verify`, { method: 'POST', cookie, body: { otp: '4321' } })).status).toBe(409)
  })

  it('allows 5 attempts per code, refuses expired codes, and limits how often codes are sent', async () => {
    fakeGobiz()
    const { cookie } = await bootstrapAdmin()
    await setupMerchant(cookie, { outlet: null })
    const verify = (otp: string) => call(`/api/admin/gobiz/otp/verify`, { method: 'POST', cookie, body: { otp } })
    expect((await verify('4321')).status).toBe(409) // nothing requested yet
    expect((await call(`/api/admin/gobiz/otp`, { method: 'POST', cookie, body: { phone: 'abc' } })).status).toBe(400)

    await call(`/api/admin/gobiz/otp`, { method: 'POST', cookie, body: { phone: '081234567890' } })
    for (let i = 0; i < 5; i++) expect((await verify('0000')).status).toBe(502)
    expect((await verify('4321')).status).toBe(409) // the code is gone after 5 attempts

    await call(`/api/admin/gobiz/otp`, { method: 'POST', cookie, body: { phone: '081234567890' } })
    await inMain(sql => sql.exec('UPDATE gb_gobiz_otp SET expires_at = 1'))
    const expired = await verify('4321')
    expect(expired.status).toBe(409)
    expect((await expired.json<{ error: string }>()).error).toContain('kedaluwarsa')

    await call(`/api/admin/gobiz/otp`, { method: 'POST', cookie, body: { phone: '081234567890' } })
    expect((await call(`/api/admin/gobiz/otp`, { method: 'POST', cookie, body: { phone: '081234567890' } })).status).toBe(429)
    expect((await call('/api/admin/merchants/m-00000000/gobiz/otp', { method: 'POST', cookie, body: { phone: '081234567890' } })).status).toBe(404)
  })
})

describe('polling and matching', () => {
  async function ready() {
    const gobiz = fakeGobiz()
    const { cookie } = await bootstrapAdmin()
    const setup = await setupMerchant(cookie)
    await call(`/api/admin/merchants/${setup.merchant.id}/callback-secret`, { method: 'POST', cookie }).then(r => r.json<CallbackSecret>())
    return { gobiz, cookie, ...setup }
  }

  it('marks the invoice paid on an exact-amount payment and sends invoice.paid', async () => {
    const { gobiz, credentials, merchant } = await ready()
    const inv = await invoice(credentials)
    const created = Date.now()
    gobiz.transactions = [
      { id: 'tx-refund', gross_amount: inv.amount * 100, transaction_status: 'REFUND', transaction_time: iso(created) },
      { id: 'tx-old', gross_amount: inv.amount * 100, transaction_status: 'SETTLEMENT', transaction_time: iso(created - 10 * 60_000) },
      { id: 'tx-other', gross_amount: (inv.amount + 1) * 100, transaction_status: 'SETTLEMENT', transaction_time: iso(created) },
      { id: 'tx-paid', gross_amount: inv.amount * 100, transaction_status: 'SETTLEMENT', transaction_time: iso(created + 1000), settlement_time: iso(created + 2000) },
    ]
    expect(await runDurableObjectAlarm(main())).toBe(true)

    expect(await read(credentials, inv.id)).toMatchObject({ status: 'paid', paid_at: iso(created + 2000) })
    const query = gobiz.analytics[0]!.searchParams
    expect(query.get('merchant_ids')).toBe('G123456789')
    expect(Date.parse(query.get('start_time')!)).toBeLessThanOrEqual(created - 5 * 60_000)
    const paid = gobiz.callbacks.find(c => c.headers.get('X-Kriskris-Event') === 'invoice.paid')!
    const payload = JSON.parse(paid.body)
    expect(Object.keys(payload)).toEqual(['event', 'delivery_id', 'invoice_id', 'merchant_id', 'amount', 'base_amount', 'unique_code', 'label', 'status', 'paid_at'])
    expect(payload).toMatchObject({ invoice_id: inv.id, merchant_id: merchant.id, amount: inv.amount, base_amount: 86500, status: 'paid', paid_at: iso(created + 2000) })
    expect(await inMain(sql => sql.exec('SELECT matched_tx_id FROM gb_invoices WHERE id = ?', inv.id).one().matched_tx_id)).toBe('tx-paid')
    // Nothing pending any more: no further polling.
    expect(await alarmAt()).toBeNull()
  })

  it('never uses one payment twice, even for a later invoice with the same total', async () => {
    const { gobiz, credentials } = await ready()
    const first = await invoice(credentials, 5000)
    gobiz.transactions = [{ id: 'tx-1', gross_amount: first.amount * 100, transaction_status: 'SETTLEMENT', transaction_time: iso(Date.now()) }]
    await runDurableObjectAlarm(main())
    expect((await read(credentials, first.id)).status).toBe('paid')
    // The total is free again; force the same unique code and keep tx-1 in the feed.
    const second = await invoice(credentials, 5000)
    await inMain(sql => sql.exec('UPDATE gb_invoices SET unique_code = ?, total = ? WHERE id = ?', first.unique_code, first.amount, second.id))
    await runDurableObjectAlarm(main())
    expect((await read(credentials, second.id)).status).toBe('pending')
  })

  it('polls a shared outlet once and pays invoices of both merchants', async () => {
    const { gobiz, cookie, credentials } = await ready()
    const other = await setupMerchant(cookie, { name: 'B' })
    const a = await invoice(credentials, 5000)
    const b = await invoice(other.credentials, 7000)
    gobiz.transactions = [a, b].map((inv, i) => ({ id: `tx-${i}`, gross_amount: inv.amount * 100, transaction_status: 'CAPTURE', transaction_time: iso(Date.now()) }))
    await runDurableObjectAlarm(main())
    expect(gobiz.analytics).toHaveLength(1)
    expect([(await read(credentials, a.id)).status, (await read(other.credentials, b.id)).status]).toEqual(['paid', 'paid'])
  })

  it('refreshes a rejected session once and stores the rotated pair', async () => {
    const { gobiz, credentials } = await ready()
    const inv = await invoice(credentials)
    gobiz.access = new Set() // access-1 no longer accepted
    gobiz.transactions = [{ id: 'tx-1', gross_amount: inv.amount * 100, transaction_status: 'SETTLEMENT', transaction_time: iso(Date.now()) }]
    await runDurableObjectAlarm(main())
    expect(gobiz.refreshes).toBe(1)
    expect((await read(credentials, inv.id)).status).toBe('paid')

    const next = await invoice(credentials, 9000)
    gobiz.transactions = [{ id: 'tx-2', gross_amount: next.amount * 100, transaction_status: 'SETTLEMENT', transaction_time: iso(Date.now()) }]
    await runDurableObjectAlarm(main())
    expect(gobiz.refreshes).toBe(1) // the stored new access token works
    expect((await read(credentials, next.id)).status).toBe('paid')
  })

  it('marks the session expired when refresh fails, answers gobiz_offline, and still expires invoices', async () => {
    const { gobiz, cookie, credentials, merchant } = await ready()
    const inv = await invoice(credentials)
    gobiz.access = new Set()
    gobiz.refresh = null
    await runDurableObjectAlarm(main())
    const { connection } = await (await call(`/api/admin/gobiz`, { cookie })).json<{ connection: GobizConnection }>()
    expect(connection).toMatchObject({ status: 'expired' })
    expect(connection.last_error).toContain('Login ulang')
    expect((await invoice(credentials, 5000)).code).toBe('gobiz_offline')

    await inMain(sql => sql.exec('UPDATE gb_invoices SET expires_at = ? WHERE id = ?', Date.now() - 1, inv.id))
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    expect((await read(credentials, inv.id)).status).toBe('expired')
  })

  it('keeps polling after a temporary GoBiz error and records it', async () => {
    const { cookie, credentials, merchant } = await ready()
    await invoice(credentials)
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('down', { status: 503 }))
    await runDurableObjectAlarm(main())
    const { connection } = await (await call(`/api/admin/gobiz`, { cookie })).json<{ connection: GobizConnection }>()
    expect(connection).toMatchObject({ status: 'active', last_error: 'Mutasi GoBiz gagal dibaca (HTTP 503).' })
    expect(await alarmAt()).not.toBeNull()
  })

  it('does not call GoBiz when nothing is pending', async () => {
    const { gobiz } = await ready()
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    expect(gobiz.analytics).toHaveLength(0)
    expect(await alarmAt()).toBeNull()
  })
})

describe('re-login while a poll is in flight', () => {
  it('drops the poller’s rotated tokens and its expiry verdict when a new login replaced the session', async () => {
    const { cookie } = await bootstrapAdmin()
    await setupMerchant(cookie)
    const result = await inMain(sql => {
      sql.exec('UPDATE gb_gobiz_sessions SET updated_at = 2 WHERE id = 1') // a new login after the poll read updated_at = 1
      const stored = storeTokens(sql, 1, 'stale-access', 'stale-refresh', 3)
      expireSession(sql, 1, 'stale verdict', 3)
      return { stored, row: sql.exec('SELECT access_token_sealed, status FROM gb_gobiz_sessions WHERE id = 1').one() }
    })
    expect(result.stored).toBe(false)
    expect(result.row.status).toBe('active')
    expect(result.row.access_token_sealed).not.toBe('stale-access')
  })
})

import { describe, expect, it } from 'vitest'
import type { ApiInvoice } from '@/features/invoices/contract'
import { parseTlv } from '@/features/qris/emv'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'
import { external, inMain, setupMerchant, sign } from './bridge'

type Envelope<T> = { ok: boolean; data: T; error?: string }
const read = <T>(response: Response) => response.json<Envelope<T>>()
const create = async (credentials: Parameters<typeof external>[0], body: unknown = { amount: 86500, label: 'Order 231' }) => {
  const response = await external(credentials, 'POST', '/api/v1/external/invoices', { body })
  return { status: response.status, body: await read<ApiInvoice & { code?: string }>(response) }
}

describe('POST /api/v1/external/invoices', () => {
  it('creates a pending invoice with a unique code and a dynamic QRIS for the exact total', async () => {
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie)
    const before = Date.now()
    const { status, body } = await create(credentials)
    expect(status).toBe(201)
    expect(body.ok).toBe(true)
    const invoice = body.data
    expect(invoice).toMatchObject({ status: 'pending', base_amount: 86500, label: 'Order 231', paid_at: null })
    expect(invoice.id).toMatch(/^inv-[a-z0-9]{12}$/)
    expect(invoice.unique_code).toBeGreaterThanOrEqual(10)
    expect(invoice.unique_code).toBeLessThanOrEqual(99)
    expect(invoice.amount).toBe(86500 + invoice.unique_code)
    expect(parseTlv(invoice.qr_payload).find(part => part.tag === '54')?.value).toBe(String(invoice.amount))
    const ttl = Date.parse(invoice.expires_at) - before
    expect(ttl).toBeGreaterThan(14 * 60_000)
    expect(ttl).toBeLessThanOrEqual(15 * 60_000 + 5_000)
  })

  it('validates amount and label like the kriskris contract', async () => {
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie)
    expect(await create(credentials, { amount: 999 })).toMatchObject({ status: 422, body: { ok: false, error: 'invalid_amount', data: { code: 'invalid_amount' } } })
    expect((await create(credentials, { amount: 1000.5 })).status).toBe(400)
    expect((await create(credentials, { amount: '5000' })).status).toBe(400)
    expect((await create(credentials, { amount: 5000, label: 'x'.repeat(65) })).status).toBe(400)
    expect((await create(credentials, { amount: 1000 })).status).toBe(201)
    const raw = await external(credentials, 'POST', '/api/v1/external/invoices', { body: undefined, headers: { 'Content-Type': 'application/json' } })
    expect(raw.status).toBe(400)
  })

  it('answers 422 gobiz_offline until the merchant has a connected outlet', async () => {
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie, { outlet: null })
    expect(await create(credentials)).toMatchObject({ status: 422, body: { error: 'gobiz_offline', data: { code: 'gobiz_offline' } } })
  })

  it('never gives two pending invoices on one outlet the same total, across merchants', async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await setupMerchant(cookie, { name: 'A' })
    const b = await setupMerchant(cookie, { name: 'B' })
    const other = await setupMerchant(cookie, { name: 'C', outlet: 'G999999999' })
    // Take 89 of the 90 codes for Rp10.000 on the shared outlet.
    await inMain(sql => {
      for (let code = 10; code < 99; code++) {
        sql.exec(`INSERT INTO gb_invoices (id, merchant_id, outlet_id, base_amount, unique_code, total, qr_payload, status, created_at, expires_at)
          VALUES (?, ?, 'G123456789', 10000, ?, ?, 'x', 'pending', ?, ?)`, `inv-seed${code}`, a.merchant.id, code, 10000 + code, Date.now(), Date.now() + 900_000)
      }
    })
    const last = await create(b.credentials, { amount: 10000 })
    expect(last.body.data.amount).toBe(10099)
    expect(await create(b.credentials, { amount: 10000 })).toMatchObject({ status: 422, body: { error: 'duplicate_pending', data: { code: 'duplicate_pending' } } })
    expect((await create(other.credentials, { amount: 10000 })).status).toBe(201)
    // A cancelled invoice frees its total again.
    await external(b.credentials, 'POST', `/api/v1/external/invoices/${last.body.data.id}/cancel`)
    expect((await create(b.credentials, { amount: 10000 })).body.data.amount).toBe(10099)
  })
})

describe('external API authentication', () => {
  it('rejects a missing or unknown key, a bad signature, a stale timestamp, and a tampered body', async () => {
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie)
    const error = async (response: Response) => [response.status, (await read(response)).error]

    expect(await error(await external({ ...credentials, api_key: 'gbk_unknown' }, 'GET', '/api/v1/external/invoices/inv-x'))).toEqual([401, 'invalid_api_key'])
    expect(await error(await external({ ...credentials, api_secret: 'wrong' }, 'GET', '/api/v1/external/invoices/inv-x'))).toEqual([401, 'invalid_signature'])
    const stale = new Date(Date.now() - 6 * 60_000).toISOString()
    expect(await error(await external(credentials, 'GET', '/api/v1/external/invoices/inv-x', { timestamp: stale }))).toEqual([401, 'timestamp_out_of_range'])

    const signed = await sign(credentials.api_secret, 'POST', '/api/v1/external/invoices', '{"amount":5000}')
    const tampered = await external(credentials, 'POST', '/api/v1/external/invoices', {
      body: { amount: 1000 }, headers: { 'X-Kriskris-Timestamp': signed.timestamp, 'X-Kriskris-Signature': signed.signature },
    })
    expect(await error(tampered)).toEqual([401, 'invalid_signature'])
  })

  it('stops accepting a key after rotation, after deactivation, and when the owner is deactivated', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie)
    const probe = () => external(credentials, 'GET', '/api/v1/external/invoices/inv-x')
    expect((await probe()).status).toBe(404)

    await call(`/api/merchants/${merchant.id}`, { method: 'PUT', cookie, body: { name: merchant.name, active: false, qris_payload: merchant.qris_payload } })
    expect((await probe()).status).toBe(401)
    await call(`/api/merchants/${merchant.id}`, { method: 'PUT', cookie, body: { name: merchant.name, active: true, qris_payload: merchant.qris_payload } })
    expect((await probe()).status).toBe(404)

    await inMain(sql => sql.exec('UPDATE users SET active = 0 WHERE id = ?', user.id))
    expect((await probe()).status).toBe(401)
    await inMain(sql => sql.exec('UPDATE users SET active = 1 WHERE id = ?', user.id))

    const rotated = await call(`/api/merchants/${merchant.id}/api-key`, { method: 'POST', cookie })
    expect(rotated.status).toBe(201)
    expect((await probe()).status).toBe(401)
  })

  it('is reachable server-to-server while the dashboard API still needs a session', async () => {
    const { cookie } = await bootstrapAdmin()
    await setupMerchant(cookie)
    // No Origin, no cookie, no Content-Type: still the external API's own 401, not the dashboard's 403/415.
    const response = await call('/api/v1/external/invoices', { method: 'POST', headers: { Origin: '', 'Content-Type': '' } })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ ok: false, error: 'invalid_api_key' })
    expect((await call('/api/merchants')).status).toBe(401)
  })

  it('limits each API key to 60 requests per minute', async () => {
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie)
    for (let i = 0; i < 60; i++) expect((await external(credentials, 'GET', '/api/v1/external/invoices/inv-x')).status).toBe(404)
    const limited = await external(credentials, 'GET', '/api/v1/external/invoices/inv-x')
    expect(limited.status).toBe(429)
    const body = await read<{ retry_after: number }>(limited)
    expect(body.error).toBe('rate_limited')
    expect(body.data.retry_after).toBeGreaterThan(0)
    expect(limited.headers.get('Retry-After')).toBe(String(body.data.retry_after))
  })
})

describe('reading and cancelling invoices', () => {
  it('reads own invoices only, in batch order, and signs the query', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'bob', password: PASSWORD, role: 'member' } })
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const bob = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'Permanent-member-123!' } }))

    const mine = await setupMerchant(admin)
    const theirs = await setupMerchant(bob, { outlet: 'G222222222' })
    const a = (await create(mine.credentials)).body.data
    const b = (await create(mine.credentials, { amount: 5000 })).body.data
    const foreign = (await create(theirs.credentials)).body.data

    const one = await read<ApiInvoice>(await external(mine.credentials, 'GET', `/api/v1/external/invoices/${a.id}`))
    expect(one.data).toEqual(a)
    expect((await external(mine.credentials, 'GET', `/api/v1/external/invoices/${foreign.id}`)).status).toBe(404)

    const batch = await read<unknown[]>(await external(mine.credentials, 'GET', `/api/v1/external/invoices/status?ids=${b.id},inv-tak-ada,${foreign.id},${a.id}`))
    expect(batch.data).toEqual([{ found: true, ...b }, { id: 'inv-tak-ada', found: false }, { id: foreign.id, found: false }, { found: true, ...a }])
    expect((await external(mine.credentials, 'GET', `/api/v1/external/invoices/status?ids=${Array.from({ length: 51 }, (_, i) => `inv-${i}`).join(',')}`)).status).toBe(400)

    const signed = await sign(mine.credentials.api_secret, 'GET', `/api/v1/external/invoices/status?ids=${a.id}`, '')
    const swapped = await external(mine.credentials, 'GET', `/api/v1/external/invoices/status?ids=${b.id}`, { headers: { 'X-Kriskris-Timestamp': signed.timestamp, 'X-Kriskris-Signature': signed.signature } })
    expect(swapped.status).toBe(401)
  })

  it('cancels a pending invoice but never a paid one', async () => {
    const { cookie } = await bootstrapAdmin()
    const { credentials } = await setupMerchant(cookie)
    const pending = (await create(credentials)).body.data
    const paid = (await create(credentials, { amount: 5000 })).body.data
    await inMain(sql => sql.exec("UPDATE gb_invoices SET status = 'paid', paid_at = 1 WHERE id = ?", paid.id))

    const cancelled = await read<ApiInvoice>(await external(credentials, 'POST', `/api/v1/external/invoices/${pending.id}/cancel`))
    expect(cancelled).toMatchObject({ ok: true, data: { id: pending.id, status: 'cancelled' } })
    const late = await read<ApiInvoice>(await external(credentials, 'POST', `/api/v1/external/invoices/${paid.id}/cancel`))
    expect(late.data.status).toBe('paid')
    expect((await external(credentials, 'POST', '/api/v1/external/invoices/inv-none/cancel')).status).toBe(404)
  })
})

import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CallbackDelivery, PingResult } from '@/features/gb/callbacks/contract'
import type { CallbackSecret } from '@/features/gb/merchants/contract'
import type { ApiInvoice } from '@/features/gb/invoices/contract'
import type { ListPage } from '@/features/list/contract'
import { claimDueCallbacks, enqueueCallback, recordAttempt } from '@/features/gb/callbacks/server'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { external, inMain, setupMerchant } from './testing'

const main = () => env.DB.get(env.DB.idFromName('main'))
const alarmAt = () => runInDurableObject(main(), (_, state) => state.storage.getAlarm())
const encoder = new TextEncoder()
async function hmac(secret: string, body: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return 'sha256=' + [...new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)))].map(b => b.toString(16).padStart(2, '0')).join('')
}

type Sent = { url: string; headers: Headers; body: string }
/** Replaces outgoing fetch with a receiver that answers `status`, and records what was sent. */
function receiver(status = 200) {
  const sent: Sent[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    sent.push({ url: request.url, headers: request.headers, body: await request.text() })
    return new Response(status === 204 ? null : 'ok', { status, headers: status >= 300 && status < 400 ? { Location: 'https://elsewhere.example/' } : {} })
  })
  return sent
}
afterEach(() => { vi.restoreAllMocks() })

async function merchantWithSecret(cookie: string) {
  const setup = await setupMerchant(cookie)
  const { callback_secret } = await (await call(`/api/admin/merchants/${setup.merchant.id}/callback-secret`, { method: 'POST', cookie })).json<CallbackSecret>()
  return { ...setup, callbackSecret: callback_secret }
}
const deliveries = async (cookie: string, merchantId: string, query = '') => (await call(`/api/admin/merchants/${merchantId}/callbacks${query}`, { cookie })).json<ListPage<CallbackDelivery>>()

describe('test.ping', () => {
  it('sends a signed test.ping to the callback URL and records the delivery', async () => {
    const sent = receiver(204)
    const { cookie } = await bootstrapAdmin()
    const { merchant, callbackSecret } = await merchantWithSecret(cookie)
    const result = await (await call(`/api/admin/merchants/${merchant.id}/test-ping`, { method: 'POST', cookie })).json<PingResult>()
    expect(result).toMatchObject({ delivered: true, status: 204 })

    expect(sent).toHaveLength(1)
    const [{ url, headers, body }] = sent as [Sent]
    expect(url).toBe('https://shop.example/webhook')
    expect(headers.get('X-Kriskris-Event')).toBe('test.ping')
    expect(headers.get('X-Kriskris-Delivery')).toBe(result.delivery_id)
    expect(headers.get('X-Kriskris-Signature')).toBe(await hmac(callbackSecret, body))
    const payload = JSON.parse(body)
    expect(Object.keys(payload)).toEqual(['event', 'delivery_id', 'merchant_id', 'ts'])
    expect(payload).toMatchObject({ event: 'test.ping', delivery_id: result.delivery_id, merchant_id: merchant.id })

    const list = await deliveries(cookie, merchant.id)
    expect(list.items).toMatchObject([{ delivery_id: result.delivery_id, event: 'test.ping', attempts: 1, last_status: 204, next_attempt_at: null }])
    expect(list.items[0]!.delivered_at).not.toBeNull()
  })

  it('reports a failed send, schedules a retry, and refuses redirects', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await merchantWithSecret(cookie)
    receiver(500)
    const before = Date.now()
    expect(await (await call(`/api/admin/merchants/${merchant.id}/test-ping`, { method: 'POST', cookie })).json()).toMatchObject({ delivered: false, status: 500 })
    const [failed] = (await deliveries(cookie, merchant.id)).items
    expect(failed!.next_attempt_at! - before).toBeGreaterThanOrEqual(60_000)
    expect(await runInMainAlarm()).toBe(false) // retry not due yet: the alarm is set for later
    vi.restoreAllMocks()

    receiver(302)
    expect(await (await call(`/api/admin/merchants/${merchant.id}/test-ping`, { method: 'POST', cookie })).json()).toMatchObject({ delivered: false, status: 0 })
  })

  it('records status 0 when no callback secret is set yet, and hides other users’ merchants', async () => {
    const sent = receiver()
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    expect(await (await call(`/api/admin/merchants/${merchant.id}/test-ping`, { method: 'POST', cookie })).json()).toMatchObject({ delivered: false, status: 0 })
    expect(sent).toHaveLength(0)
    expect((await call('/api/admin/merchants/m-00000000/test-ping', { method: 'POST', cookie })).status).toBe(404)
  })
})

/** Runs the alarm only if it is due now (runDurableObjectAlarm runs it regardless, so check the time first). */
async function runInMainAlarm() {
  const at = await alarmAt()
  if (at === null || at > Date.now()) return false
  return runDurableObjectAlarm(main())
}

describe('retry schedule', () => {
  it('retries after 1m, 5m, 30m, 2h, 12h, then gives up; a 2xx stops it', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const gaps = await inMain(sql => {
      enqueueCallback(sql, merchant.id, null, 'test.ping', {}, 0, 'd-1')
      const out: (number | null)[] = []
      let now = 0
      for (let i = 0; i < 6; i++) {
        recordAttempt(sql, 'd-1', 503, now)
        const next = sql.exec<{ next_attempt_at: number | null }>("SELECT next_attempt_at FROM gb_callbacks WHERE delivery_id = 'd-1'").one().next_attempt_at
        out.push(next === null ? null : next - now)
        now = next ?? now
      }
      enqueueCallback(sql, merchant.id, null, 'test.ping', {}, 0, 'd-2')
      recordAttempt(sql, 'd-2', 200, 5)
      return { out, delivered: sql.exec("SELECT attempts, delivered_at, next_attempt_at FROM gb_callbacks WHERE delivery_id = 'd-2'").one() }
    })
    expect(gaps.out).toEqual([60_000, 300_000, 1_800_000, 7_200_000, 43_200_000, null])
    expect(gaps.delivered).toEqual({ attempts: 1, delivered_at: 5, next_attempt_at: null })
  })

  it('never hands the same delivery to two senders at once', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const claims = await inMain(sql => {
      enqueueCallback(sql, merchant.id, null, 'test.ping', {}, 1000, 'd-1')
      return [claimDueCallbacks(sql, 1000, 10).length, claimDueCallbacks(sql, 1000, 10).length, claimDueCallbacks(sql, 1000 + 60_000, 10).length]
    })
    expect(claims).toEqual([1, 0, 1])
  })

  it('lets the owner queue a delivery that gave up for one more send', async () => {
    const sent = receiver(200)
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await merchantWithSecret(cookie)
    await inMain(sql => {
      enqueueCallback(sql, merchant.id, null, 'test.ping', {}, 0, 'd-gave-up')
      for (let i = 0; i < 6; i++) recordAttempt(sql, 'd-gave-up', 500, i)
    })
    expect((await deliveries(cookie, merchant.id, '?state=failed')).total).toBe(1)
    expect((await call(`/api/admin/merchants/${merchant.id}/callbacks/d-gave-up`, { method: 'POST', cookie })).status).toBe(200)
    expect((await call(`/api/admin/merchants/${merchant.id}/callbacks/d-gave-up`, { method: 'POST', cookie })).status).toBe(404) // already queued
    expect(await runInMainAlarm()).toBe(true)
    expect(sent).toHaveLength(1)
    expect((await deliveries(cookie, merchant.id, '?state=delivered')).items).toMatchObject([{ delivery_id: 'd-gave-up', attempts: 6, last_status: 200 }])
  })
})

describe('invoice expiry', () => {
  it('expires a pending invoice after its lifetime and sends invoice.expired', async () => {
    const sent = receiver(200)
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials, callbackSecret } = await merchantWithSecret(cookie)
    const invoice = (await (await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 86500, label: 'Order 231' } })).json<{ data: ApiInvoice }>()).data
    // A connected outlet with a pending invoice is polled every 10 seconds.
    expect(await alarmAt()).toBeLessThanOrEqual(Date.now() + 10_000)

    await inMain(sql => sql.exec('UPDATE gb_invoices SET expires_at = ? WHERE id = ?', Date.now() - 1, invoice.id))
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    expect(await runDurableObjectAlarm(main())).toBe(true)

    const status = (await (await external(credentials, 'GET', `/api/v1/external/invoices/${invoice.id}`)).json<{ data: ApiInvoice }>()).data.status
    expect(status).toBe('expired')
    const callbacks = sent.filter(request => request.url === 'https://shop.example/webhook')
    expect(callbacks).toHaveLength(1)
    const payload = JSON.parse(callbacks[0]!.body)
    expect(Object.keys(payload)).toEqual(['event', 'delivery_id', 'invoice_id', 'merchant_id', 'amount', 'base_amount', 'unique_code', 'label', 'status'])
    expect(payload).toMatchObject({ event: 'invoice.expired', invoice_id: invoice.id, merchant_id: merchant.id, amount: invoice.amount, base_amount: 86500, unique_code: invoice.unique_code, label: 'Order 231', status: 'expired' })
    expect(callbacks[0]!.headers.get('X-Kriskris-Signature')).toBe(await hmac(callbackSecret, callbacks[0]!.body))
    // Nothing left to do: the alarm is cleared.
    expect(await alarmAt()).toBeNull()
  })
})

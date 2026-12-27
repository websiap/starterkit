import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventDetail, PublicOrder, TicketCategory, TicketType } from './contract'
import type { PendingTransfer } from './payments'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })
// Duitku's answers are built inside the call: a Response made in the test's context cannot be read from the object's.
afterEach(() => { vi.restoreAllMocks() })

const sql = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => query(state.storage.sql))
const runAlarm = () => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (instance) => (instance as unknown as { alarm(): Promise<void> }).alarm())
const API_KEY = 'abcdef0123456789abcdef0123456789'
const md5 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('MD5', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** A live event with one paid ticket (quantity 2) and the given payment settings. */
async function paidEvent(settings: Record<string, unknown>) {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: `Konser ${Math.random()}`, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const ticket = await (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: {
    category_id: category!.id, name: 'Reguler', description: '', kind: 'ticket', price_type: 'paid', price: 75_000, min_donation: 0, quantity: 2, quantity_scope: 'per_date',
    min_per_order: 1, max_per_order: 2, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [],
  } })).json<TicketType>()
  const saved = await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, ...settings } } })
  expect(saved.status).toBe(200)
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return { event, ticket }
}

/** Reserves `quantity` tickets and fills step 2. */
async function checkout(event: EventDetail, ticket: TicketType, quantity = 1) {
  const reserved = await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: event.single_date!.id, items: [{ ticket_type_id: ticket.id, quantity }] } })
  expect(reserved.status).toBe(201)
  const { code, token } = await reserved.json<{ code: string; token: string }>()
  const details = await call(`/api/publik/pesanan/${code}/data?t=${token}`, { method: 'PUT', body: {
    name: 'Budi', email: 'budi@example.com', phone: '080000000101', attendees: Array.from({ length: quantity }, (_, i) => ({ name: `Tamu ${i + 1}`, email: '', phone: '' })),
  } })
  return { code, token, details }
}
const pay = (code: string, token: string, method: string) => call(`/api/publik/pesanan/${code}/bayar?t=${token}`, { method: 'POST', body: { method } })
const order = async (code: string, token: string) => (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()

async function setUpDuitku() {
  const saved = await call('/api/admin/settings/event-payments', { method: 'PUT', cookie: admin, body: { changes: {
    'event.duitkuMerchantCode': 'DS12345', 'event.duitkuApiKey': API_KEY, 'event.duitkuMode': 'sandbox', 'event.duitkuQrisMethod': 'SP',
  } } })
  expect(saved.status).toBe(200)
}

/** Duitku's callback as its servers send it: a form post, signed with the API key. */
async function callback(merchantOrderId: string, amount: number, resultCode = '00', key = API_KEY) {
  const form = new FormData()
  for (const [k, v] of Object.entries({ merchantCode: 'DS12345', amount: String(amount), merchantOrderId, resultCode, reference: 'DREF1', signature: await md5(`DS12345${amount}${merchantOrderId}${key}`) })) form.append(k, v)
  return exports.default.fetch(new Request('http://example.com/api/webhook/duitku', { method: 'POST', body: form }))
}

describe('transfer manual', () => {
  it('holds the tickets, lets the buyer say they paid, and completes when the organizer marks it paid', async () => {
    const { event, ticket } = await paidEvent({ duitku: false, transfer: true, transfer_instructions: 'Bank Contoh 000 a.n. Panitia', transfer_hold_hours: 24 })
    const { code, token, details } = await checkout(event, ticket)
    const afterDetails = await details.json<PublicOrder>()
    expect(afterDetails).toMatchObject({ status: 'reserved', details_done: true, payment: { methods: ['transfer'], transfer_instructions: 'Bank Contoh 000 a.n. Panitia' } })

    const waiting = await (await pay(code, token, 'transfer')).json<PublicOrder>()
    expect(waiting.status).toBe('awaiting_transfer')
    expect(Date.parse(waiting.reserved_until!) - Date.now()).toBeGreaterThan(23 * 3_600_000)
    expect((await call(`/api/publik/pesanan/${code}/sudah-bayar?t=${token}`, { method: 'POST' })).status).toBe(200)

    const [pending] = await (await call(`/api/acara/${event.id}/transfer`, { cookie: admin })).json<PendingTransfer[]>()
    expect(pending).toMatchObject({ code, name: 'Budi', total: 75_000, status: 'awaiting_transfer' })
    expect(pending!.payment_reported_at).not.toBeNull()

    const member = await accountSession(admin)
    expect((await call(`/api/admin/acara/${event.id}/pesanan/${pending!.id}/lunas`, { method: 'POST', cookie: member })).status).toBe(403)
    expect((await call(`/api/admin/acara/${event.id}/pesanan/${pending!.id}/lunas`, { method: 'POST', cookie: admin })).status).toBe(200)
    expect((await order(code, token)).status).toBe('completed')
  })

  it('marks an expired transfer paid only while its tickets still fit', async () => {
    const { event, ticket } = await paidEvent({ duitku: false, transfer: true })
    const first = await checkout(event, ticket, 2)
    await pay(first.code, first.token, 'transfer')
    await sql((db) => db.exec(`UPDATE event_orders SET reserved_until = '2000-01-01T00:00:00.000Z' WHERE code = ?`, first.code))
    const second = await checkout(event, ticket, 2)
    const [expired] = (await (await call(`/api/acara/${event.id}/transfer`, { cookie: admin })).json<PendingTransfer[]>()).filter((o) => o.code === first.code)
    expect(expired!.status).toBe('expired')
    const refused = await call(`/api/admin/acara/${event.id}/pesanan/${expired!.id}/lunas`, { method: 'POST', cookie: admin })
    expect(refused.status).toBe(409)
    await call(`/api/publik/pesanan/${second.code}/batal?t=${second.token}`, { method: 'POST' })
    expect((await call(`/api/admin/acara/${event.id}/pesanan/${expired!.id}/lunas`, { method: 'POST', cookie: admin })).status).toBe(200)
  })

  it('refuses a paid order when the event has no way to pay', async () => {
    const { event, ticket } = await paidEvent({ duitku: true, transfer: false })
    const { details } = await checkout(event, ticket)
    expect(details.status).toBe(409)
    expect((await details.json<{ error: string }>()).error).toMatch(/Pembayaran belum tersedia/)
  })
})

describe('Duitku', () => {
  it('opens a QRIS transaction, then completes the order on a signed callback with the exact amount', async () => {
    await setUpDuitku()
    const { event, ticket } = await paidEvent({ duitku: true, transfer: false })
    expect((await (await call(`/api/acara/${event.id}`, { cookie: admin })).json<EventDetail>()).duitku_ready).toBe(true)
    const { code, token } = await checkout(event, ticket, 2)
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => Response.json({ statusCode: '00', reference: 'DREF1', qrString: '00020101021226...' }))
    const paying = await (await pay(code, token, 'qris')).json<PublicOrder>()
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe('https://sandbox.duitku.com/webapi/api/merchant/v2/inquiry')
    const body = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>
    expect(body).toMatchObject({ merchantCode: 'DS12345', paymentAmount: 150_000, merchantOrderId: `${code}-1`, paymentMethod: 'SP', callbackUrl: 'http://example.com/api/webhook/duitku' })
    expect(body.signature).toBe(await md5(`DS12345${code}-1150000${API_KEY}`))
    expect(paying).toMatchObject({ status: 'awaiting_payment', payment: { current: { method: 'qris', qr_string: '00020101021226...' } } })

    expect((await callback(`${code}-1`, 150_000, '00', 'wrong-key-wrong-key-wrong-key-00')).status).toBe(400)
    expect((await callback(`${code}-1`, 100_000)).status).toBe(400)
    expect((await order(code, token)).status).toBe('awaiting_payment')
    expect((await callback(`${code}-1`, 150_000)).status).toBe(200)
    expect((await order(code, token)).status).toBe('completed')
    expect((await callback(`${code}-1`, 150_000)).status).toBe(200)
    expect((await callback('AC-NOPE00-1', 150_000)).status).toBe(404)
  })

  it('completes a late payment while the tickets fit, and asks for a refund once they are gone', async () => {
    await setUpDuitku()
    const { event, ticket } = await paidEvent({ duitku: true })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ statusCode: '00', reference: 'R', qrString: 'QR' }))
    const late = await checkout(event, ticket, 2)
    await pay(late.code, late.token, 'qris')
    await sql((db) => db.exec(`UPDATE event_orders SET reserved_until = '2000-01-01T00:00:00.000Z' WHERE code = ?`, late.code))
    expect((await callback(`${late.code}-1`, 150_000)).status).toBe(200)
    expect((await order(late.code, late.token)).status).toBe('completed')

    const { event: other, ticket: otherTicket } = await paidEvent({ duitku: true })
    const gone = await checkout(other, otherTicket, 2)
    await pay(gone.code, gone.token, 'qris')
    await sql((db) => db.exec(`UPDATE event_orders SET reserved_until = '2000-01-01T00:00:00.000Z' WHERE code = ?`, gone.code))
    const winner = await checkout(other, otherTicket, 2)
    await pay(winner.code, winner.token, 'qris')
    expect((await callback(`${gone.code}-1`, 150_000)).status).toBe(200)
    expect((await order(gone.code, gone.token)).status).toBe('needs_refund')

    // The date was cancelled meanwhile: a refund, whether the order still waited or had expired.
    const { event: ended, ticket: endedTicket } = await paidEvent({ duitku: true })
    const waiting = await checkout(ended, endedTicket)
    await pay(waiting.code, waiting.token, 'qris')
    const expired = await checkout(ended, endedTicket)
    await pay(expired.code, expired.token, 'qris')
    await sql((db) => db.exec(`UPDATE event_orders SET reserved_until = '2000-01-01T00:00:00.000Z' WHERE code = ?`, expired.code))
    expect((await call(`/api/admin/acara/${ended.id}/jadwal/massal`, { method: 'POST', cookie: admin, body: { ids: [ended.single_date!.id], change: { action: 'cancel', confirmed: true, reason: 'Pembicara sakit' } } })).status).toBe(200)
    for (const { code, token } of [waiting, expired]) {
      expect((await callback(`${code}-1`, 75_000)).status).toBe(200)
      expect(await order(code, token)).toMatchObject({ status: 'needs_refund', refund_due: { amount: 75_000 } })
    }
  })

  it('asks Duitku about an overdue transaction from the alarm, and expires the order when unpaid', async () => {
    await setUpDuitku()
    const { event, ticket } = await paidEvent({ duitku: true })
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => Response.json({ statusCode: '00', reference: 'R', qrString: 'QR' }))
    const paid = await checkout(event, ticket)
    await pay(paid.code, paid.token, 'qris')
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => Response.json({ statusCode: '00', reference: 'R2', qrString: 'QR2' }))
    const unpaid = await checkout(event, ticket)
    await pay(unpaid.code, unpaid.token, 'qris')
    await sql((db) => { db.exec(`UPDATE event_payments SET expires_at = '2000-01-01T00:00:00.000Z'`); db.exec(`UPDATE event_orders SET reserved_until = '2000-01-01T00:00:00.000Z'`) })
    const status = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const id = (JSON.parse(String(init!.body)) as { merchantOrderId: string }).merchantOrderId
      return Response.json({ statusCode: id === `${paid.code}-1` ? '00' : '01', amount: '75000' })
    })
    await runAlarm()
    expect(status.mock.calls.filter(([url]) => String(url).endsWith('/transactionStatus'))).toHaveLength(2)
    expect((await order(paid.code, paid.token)).status).toBe('completed')
    expect((await order(unpaid.code, unpaid.token)).status).toBe('expired')
  })
})

describe('event payment settings', () => {
  it('validates them and shows them to the dashboard', async () => {
    const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'X', kind: 'recurring', timezone: 'Asia/Jakarta' } })).json<EventDetail>()
    expect(event.settings).toMatchObject({ order_timeout_minutes: 15, duitku: true, transfer: false })
    const bad = await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, order_timeout_minutes: 2 } } })
    expect(bad.status).toBe(400)
    expect((await call('/api/admin/pembayaran/uji', { method: 'POST', cookie: admin }).then((r) => r.json<{ ok: boolean }>())).ok).toBe(false)
  })
})

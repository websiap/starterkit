import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, OrderDetail, PromoCode, PublicOrder, PublicPromo, Report, TicketCategory, TicketType } from './contract'
import type { PublicCategory } from './checkout'
import { promoDiscounts } from './pricing'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

describe('promo discounts', () => {
  const lines = [{ ticket_type_id: 1, unit_price: 50_000, quantity: 2 }, { ticket_type_id: 2, unit_price: 30_000, quantity: 1 }]
  it('takes a percent, a fixed amount per ticket, or a fixed amount spread over the order', () => {
    expect(promoDiscounts(lines, { discount_type: 'percent', discount_scope: 'per_ticket', amount: 10, ticket_type_ids: null })).toEqual([10_000, 3_000])
    expect(promoDiscounts(lines, { discount_type: 'percent', discount_scope: 'per_ticket', amount: 10, ticket_type_ids: [2] })).toEqual([0, 3_000])
    expect(promoDiscounts(lines, { discount_type: 'fixed', discount_scope: 'per_ticket', amount: 40_000, ticket_type_ids: null })).toEqual([80_000, 30_000])
    expect(promoDiscounts(lines, { discount_type: 'fixed', discount_scope: 'per_order', amount: 26_000, ticket_type_ids: null })).toEqual([20_000, 6_000])
    expect(promoDiscounts(lines, { discount_type: 'fixed', discount_scope: 'per_order', amount: 1_000_000, ticket_type_ids: null })).toEqual([100_000, 30_000])
    expect(promoDiscounts(lines, { discount_type: 'none', discount_scope: 'per_ticket', amount: 0, ticket_type_ids: null })).toEqual([0, 0])
    expect(promoDiscounts(lines, null)).toEqual([0, 0])
  })
})

const TICKET = { description: '', kind: 'ticket', price_type: 'paid', min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 10, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

async function setUp() {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Konser', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (body: Record<string, unknown>) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, ...body } })).json<TicketType>()
  const regular = await save({ name: 'Reguler', price: 100_000, quantity: 50 })
  const sponsor = await save({ name: 'Sponsor', price: 50_000, quantity: 10, requires_promo: true })
  await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, transfer: true } } })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return { event, regular, sponsor, dateId: event.single_date!.id }
}

const savePromo = (eventId: number, body: Record<string, unknown>) =>
  call(`/api/admin/acara/${eventId}/promo`, { method: 'POST', cookie: admin, body: { discount_type: 'percent', amount: 10, ticket_type_ids: null, max_uses: null, expires_at: null, ...body } })
const visible = async (slug: string, dateId: number, promo = '') =>
  (await (await call(`/api/publik/acara/${slug}/tiket?tanggal=${dateId}${promo ? `&promo=${promo}` : ''}`)).json<PublicCategory[]>()).flatMap((c) => c.tickets.map((t) => t.name))
const reserve = (slug: string, dateId: number, items: { ticket_type_id: number; quantity: number }[], promo?: string) =>
  call(`/api/publik/acara/${slug}/pesan`, { method: 'POST', body: { date_id: dateId, items, ...(promo ? { promo_code: promo } : {}) } })

describe('kode promo', () => {
  it('discounts, unlocks tickets, counts uses, and reports', async () => {
    const { event, regular, sponsor, dateId } = await setUp()
    expect((await savePromo(event.id, { code: 'hemat10', max_uses: 2 })).status).toBe(201)
    expect((await savePromo(event.id, { code: 'SPONSOR', discount_type: 'none', ticket_type_ids: [sponsor.id] })).status).toBe(201)
    expect((await savePromo(event.id, { code: 'HEMAT10' })).status).toBe(400)

    expect(await (await call(`/api/publik/acara/${event.slug}/promo?kode=hemat10`)).json<PublicPromo>()).toEqual({ code: 'HEMAT10', discount_type: 'percent', discount_scope: 'per_ticket', amount: 10, ticket_type_ids: null })
    expect((await call(`/api/publik/acara/${event.slug}/promo?kode=NOPE`)).status).toBe(404)

    expect(await visible(event.slug, dateId)).toEqual(['Reguler'])
    expect(await visible(event.slug, dateId, 'sponsor')).toEqual(['Reguler', 'Sponsor'])
    expect(await visible(event.slug, dateId, 'HEMAT10')).toEqual(['Reguler', 'Sponsor'])
    expect((await reserve(event.slug, dateId, [{ ticket_type_id: sponsor.id, quantity: 1 }])).status).toBe(409)

    const first = await (await reserve(event.slug, dateId, [{ ticket_type_id: regular.id, quantity: 2 }], 'hemat10')).json<{ code: string; token: string }>()
    const order = await (await call(`/api/publik/pesanan/${first.code}?t=${first.token}`)).json<PublicOrder>()
    expect(order).toMatchObject({ subtotal: 200_000, discount: 20_000, total: 180_000, promo_code: 'HEMAT10' })
    const unlocked = await (await reserve(event.slug, dateId, [{ ticket_type_id: sponsor.id, quantity: 1 }], 'SPONSOR')).json<{ code: string; token: string }>()
    expect((await (await call(`/api/publik/pesanan/${unlocked.code}?t=${unlocked.token}`)).json<PublicOrder>()).total).toBe(50_000)

    // A cancelled checkout gives its use back; the limit holds otherwise.
    const second = await (await reserve(event.slug, dateId, [{ ticket_type_id: regular.id, quantity: 1 }], 'HEMAT10')).json<{ code: string; token: string }>()
    const third = await reserve(event.slug, dateId, [{ ticket_type_id: regular.id, quantity: 1 }], 'HEMAT10')
    expect(await third.json()).toEqual({ error: 'Kode promo sudah habis dipakai.' })
    await call(`/api/publik/pesanan/${second.code}/batal?t=${second.token}`, { method: 'POST' })
    expect((await reserve(event.slug, dateId, [{ ticket_type_id: regular.id, quantity: 1 }], 'HEMAT10')).status).toBe(201)

    // Organizers see uses and the discount given once orders are paid.
    await call(`/api/publik/pesanan/${first.code}/data?t=${first.token}`, { method: 'PUT', body: { name: 'Budi', email: 'budi@example.com', phone: '081234567890', attendees: [{ name: 'Budi', email: '', phone: '' }, { name: 'Ani', email: '', phone: '' }] } })
    await call(`/api/publik/pesanan/${first.code}/bayar?t=${first.token}`, { method: 'POST', body: { method: 'transfer' } })
    const orderId = (await (await call(`/api/acara/${event.id}/pesanan?q=${first.code}`, { cookie: admin })).json<{ items: { id: number }[] }>()).items[0]!.id
    await call(`/api/admin/acara/${event.id}/pesanan/${orderId}/lunas`, { method: 'POST', cookie: admin })
    expect((await (await call(`/api/acara/${event.id}/pesanan/${orderId}`, { cookie: admin })).json<OrderDetail>()).promo_code).toBe('HEMAT10')
    const codes = await (await call(`/api/acara/${event.id}/promo`, { cookie: admin })).json<PromoCode[]>()
    expect(codes.find((c) => c.code === 'HEMAT10')).toMatchObject({ uses: 2, max_uses: 2, discount_total: 20_000 })
    const report = await (await call(`/api/acara/${event.id}/laporan/promo`, { cookie: admin })).json<Report>()
    expect(report.rows[0]).toMatchObject({ code: 'HEMAT10', kind: 'Diskon 10%', orders: 1, discount: 20_000, sales: 180_000 })

    // A used code cannot be deleted; an expired one stops working.
    const hemat = codes.find((c) => c.code === 'HEMAT10')!
    expect((await call(`/api/admin/acara/${event.id}/promo/${hemat.id}`, { method: 'DELETE', cookie: admin })).status).toBe(400)
    await call(`/api/admin/acara/${event.id}/promo/${hemat.id}`, { method: 'PUT', cookie: admin, body: { code: 'HEMAT10', discount_type: 'percent', amount: 10, ticket_type_ids: null, max_uses: null, expires_at: '2020-01-01T00:00' } })
    expect(await (await call(`/api/publik/acara/${event.slug}/promo?kode=HEMAT10`)).json()).toEqual({ error: 'Kode promo sudah kedaluwarsa.' })
  })

  it('validates codes', async () => {
    const { event, regular } = await setUp()
    expect((await savePromo(event.id, { code: 'AB' })).status).toBe(400)
    expect((await savePromo(event.id, { code: 'BAD CODE' })).status).toBe(400)
    expect((await savePromo(event.id, { code: 'MAX', amount: 120 })).status).toBe(400)
    expect((await savePromo(event.id, { code: 'FIX', discount_type: 'fixed', amount: 0 })).status).toBe(400)
    expect((await savePromo(event.id, { code: 'OTHER', ticket_type_ids: [regular.id + 999] })).status).toBe(400)
    expect((await reserve(event.slug, event.single_date!.id, [{ ticket_type_id: regular.id, quantity: 1 }], 'NOPE')).status).toBe(409)
  })
})

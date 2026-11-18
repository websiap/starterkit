import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, OrderDetail, PublicOrder, Report, TaxFee, TicketCategory, TicketType } from './contract'
import type { PublicCategory } from './checkout'
import { priceLine, totals, unitWithCharges, type TaxFeeRule } from './pricing'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const PPN: TaxFeeRule = { id: 1, name: 'PPN', kind: 'tax', calculation: 'percent', rate: 11 }
const SERVICE: TaxFeeRule = { id: 2, name: 'Layanan', kind: 'fee', calculation: 'fixed', rate: 2_500 }

describe('pricing', () => {
  it('adds taxes on the discounted base and fixed fees per unit, rounded to the rupiah', () => {
    expect(priceLine({ unit_price: 50_000, quantity: 2, charges: [PPN, SERVICE] })).toMatchObject({ discount: 0, tax: 11_000, fee: 5_000 })
    expect(priceLine({ unit_price: 50_000, quantity: 2, discount: 10_000, charges: [PPN] }).tax).toBe(9_900)
    expect(priceLine({ unit_price: 33_333, quantity: 1, charges: [PPN] }).tax).toBe(3_667)
    expect(totals([{ unit_price: 50_000, quantity: 2, discount: 10_000, charges: [PPN, SERVICE] }, { unit_price: 0, quantity: 1, charges: [SERVICE] }]))
      .toEqual({ subtotal: 100_000, discount: 10_000, tax: 9_900, fee: 5_000, total: 104_900 })
    expect(priceLine({ unit_price: 10_000, quantity: 1, discount: 50_000, charges: [SERVICE] })).toMatchObject({ discount: 10_000, fee: 0 })
    expect(unitWithCharges(100_000, [PPN, SERVICE])).toBe(113_500)
  })
})

const TICKET = { description: '', kind: 'ticket', price_type: 'paid', min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

async function setUp() {
  const rule = async (body: Record<string, unknown>) => (await call('/api/admin/pajak', { method: 'POST', cookie: admin, body })).json<TaxFee>()
  const ppn = await rule({ name: 'PPN', kind: 'tax', calculation: 'percent', rate: 11, auto_add: true })
  const service = await rule({ name: 'Biaya layanan', kind: 'fee', calculation: 'fixed', rate: 2_500, auto_add: false })
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Seminar', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (body: Record<string, unknown>) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, ...body } })).json<TicketType>()
  const regular = await save({ name: 'Reguler', price: 100_000, quantity: 20 })
  const vip = await save({ name: 'VIP', price: 200_000, quantity: 5, tax_fee_ids: [ppn.id, service.id] })
  await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, transfer: true } } })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return { event, regular, vip, ppn, service, dateId: event.single_date!.id }
}

describe('taxes and fees', () => {
  it('attaches rules to tickets, charges them at checkout, and keeps them on the order', async () => {
    const { event, regular, vip, ppn, service, dateId } = await setUp()
    expect(regular.tax_fee_ids).toEqual([ppn.id])
    expect(vip.tax_fee_ids.sort()).toEqual([ppn.id, service.id].sort())
    const rules = await (await call('/api/pajak', { cookie: admin })).json<TaxFee[]>()
    expect(rules.find((r) => r.id === ppn.id)).toMatchObject({ tickets: 2, auto_add: true })

    const tickets = await (await call(`/api/publik/acara/${event.slug}/tiket?tanggal=${dateId}`)).json<PublicCategory[]>()
    expect(tickets[0]!.tickets.find((t) => t.id === vip.id)!.charges.map((c) => c.name)).toEqual(['PPN', 'Biaya layanan'])

    const { code, token } = await (await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 1 }, { ticket_type_id: vip.id, quantity: 2 }] } })).json<{ code: string; token: string }>()
    const order = await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()
    // Reguler: 100.000 + 11% = 111.000; VIP: 400.000 + 44.000 + 2 × 2.500 = 449.000.
    expect(order).toMatchObject({ subtotal: 500_000, discount: 0, total: 560_000 })
    expect(order.charges).toEqual([{ name: 'PPN', kind: 'tax', amount: 55_000 }, { name: 'Biaya layanan', kind: 'fee', amount: 5_000 }])

    // A changed or deleted rule leaves placed orders alone.
    await call(`/api/admin/pajak/${ppn.id}`, { method: 'PUT', cookie: admin, body: { name: 'PPN', kind: 'tax', calculation: 'percent', rate: 12, auto_add: true } })
    await call(`/api/admin/pajak/${service.id}`, { method: 'DELETE', cookie: admin })
    expect((await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()).total).toBe(560_000)
    const after = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
    expect(after[0]!.tickets.find((t) => t.id === vip.id)!.tax_fee_ids).toEqual([ppn.id])

    // Manual orders are charged too; "Gratis (undangan)" is not.
    const manual = await (await call(`/api/admin/acara/${event.id}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 1 }], name: 'Sari', email: '', phone: '', payment: 'cash' } })).json<{ id: number }>()
    const detail = await (await call(`/api/acara/${event.id}/pesanan/${manual.id}`, { cookie: admin })).json<OrderDetail>()
    expect(detail).toMatchObject({ subtotal: 100_000, tax: 12_000, total: 112_000, charges: [{ name: 'PPN', kind: 'tax', amount: 12_000 }] })
    const invite = await (await call(`/api/admin/acara/${event.id}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 1 }], name: 'Tamu', email: '', phone: '', payment: 'free' } })).json<{ id: number }>()
    expect((await (await call(`/api/acara/${event.id}/pesanan/${invite.id}`, { cookie: admin })).json<OrderDetail>()).total).toBe(0)

    const report = await (await call('/api/laporan/pajak', { cookie: admin })).json<Report>()
    expect(report.rows).toEqual([{ name: 'PPN', kind: 'Pajak', orders: 1, amount: 12_000 }])
  })

  it('validates rules and needs a manager', async () => {
    const post = (body: Record<string, unknown>) => call('/api/admin/pajak', { method: 'POST', cookie: admin, body })
    expect((await post({ name: '', kind: 'tax', calculation: 'percent', rate: 11 })).status).toBe(400)
    expect((await post({ name: 'X', kind: 'tax', calculation: 'percent', rate: 150 })).status).toBe(400)
    expect((await post({ name: 'X', kind: 'fee', calculation: 'fixed', rate: 2.5 })).status).toBe(400)
    expect((await post({ name: 'X', kind: 'tax', calculation: 'percent', rate: 0 })).status).toBe(400)
    expect((await post({ name: 'PPN', kind: 'tax', calculation: 'percent', rate: 11.5 })).status).toBe(201)
    expect((await call('/api/admin/pajak/999', { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call('/api/pajak')).status).toBe(401)
  })
})

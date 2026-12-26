import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AttendeeDetail, AttendeeSummary, EventDetail, OrderDetail, OrderSummary, PublicOrder, TicketCategory, TicketType } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const sql = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => query(state.storage.sql))

const TICKET = { description: '', kind: 'ticket', price_type: 'paid', min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

/** A live event with a paid ticket (Reguler, 3 units), a free one (VIP, 1 unit), and transfer manual on. */
async function setUp() {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: `Kelas ${Math.random()}`, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (body: Record<string, unknown>) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, ...body } })).json<TicketType>()
  const regular = await save({ name: 'Reguler', price: 50_000, quantity: 3 })
  const vip = await save({ name: 'VIP', price_type: 'free', price: 0, quantity: 1 })
  await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, transfer: true } } })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return { event, regular, vip, dateId: event.single_date!.id }
}

/** A buyer reserves, fills step 2, and chooses transfer manual. */
async function buy(slug: string, dateId: number, ticket: TicketType, quantity: number, name = 'Budi') {
  const { code, token } = await (await call(`/api/publik/acara/${slug}/pesan`, { method: 'POST', body: { date_id: dateId, items: [{ ticket_type_id: ticket.id, quantity }] } })).json<{ code: string; token: string }>()
  await call(`/api/publik/pesanan/${code}/data?t=${token}`, { method: 'PUT', body: {
    name, email: `${name.toLowerCase()}@example.com`, phone: '080000000101', attendees: Array.from({ length: quantity }, (_, i) => ({ name: `${name} ${i + 1}`, email: '', phone: '' })),
  } })
  await call(`/api/publik/pesanan/${code}/bayar?t=${token}`, { method: 'POST', body: { method: 'transfer' } })
  return { code, token }
}

const orders = async (eventId: number, query = '', cookie = admin) => (await call(`/api/acara/${eventId}/pesanan${query}`, { cookie })).json<ListPage<OrderSummary>>()
const attendees = async (eventId: number, query = '') => (await call(`/api/acara/${eventId}/peserta${query}`, { cookie: admin })).json<ListPage<AttendeeSummary>>()
const detail = async (eventId: number, orderId: number) => (await call(`/api/acara/${eventId}/pesanan/${orderId}`, { cookie: admin })).json<OrderDetail>()
const manual = (eventId: number, body: Record<string, unknown>, cookie = admin) => call(`/api/admin/acara/${eventId}/pesanan`, { method: 'POST', cookie, body })
const publicOrder = async (code: string, token: string) => (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()
const remaining = async (slug: string, dateId: number, ticketId: number) => {
  const categories = await (await call(`/api/publik/acara/${slug}/tiket?tanggal=${dateId}`)).json<{ tickets: { id: number; remaining: number | null }[] }[]>()
  return categories.flatMap((c) => c.tickets).find((t) => t.id === ticketId)?.remaining
}

describe('orders list', () => {
  it('lists orders with filters and search, hides checkouts left before paying, and exports CSV', async () => {
    const { event, regular, dateId } = await setUp()
    const paid = await buy(event.slug, dateId, regular, 2, 'Budi')
    // A checkout left at step 1: not listed.
    await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 1 }] } })
      .then((r) => r.json<{ code: string; token: string }>()).then(({ code, token }) => call(`/api/publik/pesanan/${code}/batal?t=${token}`, { method: 'POST' }))
    const made = await (await manual(event.id, { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 1 }], name: 'Sari', email: '', phone: '', payment: 'cash' })).json<{ id: number; code: string }>()

    const all = await orders(event.id)
    expect(all.total).toBe(2)
    expect(all.items.map((o) => o.code)).toEqual([made.code, paid.code])
    expect(all.items[1]).toMatchObject({ status: 'awaiting_transfer', units: 2, total: 100_000, source: 'online', refund: 'none' })
    expect(all.items[0]).toMatchObject({ status: 'completed', source: 'manual', payment_method: 'cash' })
    expect((await orders(event.id, '?status=completed')).items.map((o) => o.code)).toEqual([made.code])
    expect((await orders(event.id, '?source=online')).items.map((o) => o.code)).toEqual([paid.code])
    expect((await orders(event.id, `?q=${paid.code.slice(3)}`)).total).toBe(1)
    expect((await orders(event.id, '?q=sari')).total).toBe(1)
    expect((await orders(event.id, `?tiket=${regular.id + 999}`)).total).toBe(0)
    expect((await orders(event.id, `?tanggal=${dateId}`)).total).toBe(2)
    expect(await (await call(`/api/acara/${event.id}`, { cookie: admin })).json<EventDetail>()).toMatchObject({ orders: 2, attendees: 3 })

    const csv = await call(`/api/acara/${event.id}/pesanan/ekspor?status=awaiting_transfer`, { cookie: admin })
    expect(csv.headers.get('content-type')).toContain('text/csv')
    const lines = (await csv.text()).replace(/^﻿/, '').trim().split('\r\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain(paid.code)
    expect(lines[1]).toContain('2x Reguler')

    // Petugas read orders but cannot change them.
    const member = await accountSession(admin)
    expect((await orders(event.id, '', member)).total).toBe(2)
    expect((await manual(event.id, { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 1 }], name: 'X', payment: 'cash' }, member)).status).toBe(403)
    expect((await call(`/api/acara/${event.id + 999}/pesanan`, { cookie: admin })).status).toBe(404)
  })
})

describe('order actions', () => {
  it('shows an order with items, attendees, and timeline; cancels it with a refund and releases its tickets', async () => {
    const { event, regular, dateId } = await setUp()
    const { code, token } = await buy(event.slug, dateId, regular, 3)
    expect(await remaining(event.slug, dateId, regular.id)).toBe(0)
    const [listed] = (await orders(event.id)).items
    const order = await detail(event.id, listed!.id)
    expect(order).toMatchObject({ code, token, status: 'awaiting_transfer', refundable: 0, items: [{ name: 'Reguler', quantity: 3, unit_price: 50_000 }] })
    expect(order.attendees.map((a) => [a.name, a.status])).toEqual([['Budi 1', 'unpaid'], ['Budi 2', 'unpaid'], ['Budi 3', 'unpaid']])
    expect(order.log.map((l) => l.action)).toEqual(['created', 'details', 'awaiting_transfer'])

    expect((await call(`/api/admin/acara/${event.id}/pesanan/${order.id}/lunas`, { method: 'POST', cookie: admin })).status).toBe(200)
    expect((await detail(event.id, order.id)).refundable).toBe(150_000)

    const refund = (amount: number) => call(`/api/admin/acara/${event.id}/pesanan/${order.id}/refund`, { method: 'POST', cookie: admin, body: { amount } })
    expect((await refund(200_000)).status).toBe(409)
    expect((await refund(50_000)).status).toBe(200)
    expect((await orders(event.id, '?refund=partial')).total).toBe(1)

    expect((await call(`/api/admin/acara/${event.id}/pesanan/${order.id}/batal`, { method: 'POST', cookie: admin, body: { refund: true } })).status).toBe(200)
    const cancelled = await detail(event.id, order.id)
    expect(cancelled).toMatchObject({ status: 'cancelled', refunded: 150_000, refund: 'full', refundable: 0 })
    expect(cancelled.attendees.every((a) => a.status === 'cancelled')).toBe(true)
    expect(cancelled.log.map((l) => l.action).slice(-3)).toEqual(['refunded', 'cancelled', 'refunded'])
    expect(await remaining(event.slug, dateId, regular.id)).toBe(3)
    expect((await publicOrder(code, token)).status).toBe('cancelled')
    expect((await call(`/api/admin/acara/${event.id}/pesanan/${order.id}/batal`, { method: 'POST', cookie: admin, body: {} })).status).toBe(409)
  })

  it('edits the buyer and keeps internal notes, logging the change', async () => {
    const { event, regular, dateId } = await setUp()
    const { code, token } = await buy(event.slug, dateId, regular, 1)
    const [listed] = (await orders(event.id)).items
    const patch = (body: unknown) => call(`/api/admin/acara/${event.id}/pesanan/${listed!.id}`, { method: 'PATCH', cookie: admin, body })
    expect((await patch({ name: '', email: '', phone: '' })).status).toBe(400)
    expect((await patch({ name: 'Budi Santoso', email: 'budi@example.com', phone: '080000000102' })).status).toBe(200)
    expect((await patch({ notes: 'Minta kuitansi.' })).status).toBe(200)
    const order = await detail(event.id, listed!.id)
    expect(order).toMatchObject({ name: 'Budi Santoso', phone: '6280000000102', notes: 'Minta kuitansi.' })
    expect(order.log.at(-1)).toMatchObject({ action: 'edited', detail: 'Data pemesan diubah: nama, WhatsApp' })
    expect(await publicOrder(code, token)).not.toHaveProperty('notes')
    // Another event's id never reaches this order.
    const other = await setUp()
    expect((await call(`/api/acara/${other.event.id}/pesanan/${listed!.id}`, { cookie: admin })).status).toBe(404)
  })
})

describe('manual orders', () => {
  it('asks before going past capacity, and records the override in the timeline', async () => {
    const { event, regular, vip, dateId } = await setUp()
    const body = { date_id: dateId, items: [{ ticket_type_id: vip.id, quantity: 2 }], name: 'Tamu Undangan', email: '', phone: '', payment: 'free' }
    const full = await manual(event.id, body)
    expect(full.status).toBe(409)
    expect(await full.json()).toMatchObject({ full: true, error: 'VIP tinggal 1.' })
    const forced = await manual(event.id, { ...body, override: true })
    expect(forced.status).toBe(201)
    const order = await detail(event.id, (await forced.json<{ id: number }>()).id)
    expect(order).toMatchObject({ status: 'completed', payment_method: 'free', total: 0, source: 'manual' })
    expect(order.attendees.map((a) => a.name)).toEqual(['Tamu Undangan', 'Tamu Undangan'])
    expect(order.log.map((l) => [l.action, l.detail])).toContainEqual(['override', 'VIP tinggal 1.'])

    // Unpaid: tickets issued as unpaid, held, then Tandai lunas.
    const unpaid = await (await manual(event.id, { date_id: dateId, items: [{ ticket_type_id: regular.id, quantity: 2 }], name: 'Rina', payment: 'unpaid' })).json<{ id: number }>()
    expect(await detail(event.id, unpaid.id)).toMatchObject({ status: 'awaiting_transfer', total: 100_000, paid_at: null })
    expect(await remaining(event.slug, dateId, regular.id)).toBe(1)
    expect((await call(`/api/admin/acara/${event.id}/pesanan/${unpaid.id}/lunas`, { method: 'POST', cookie: admin })).status).toBe(200)
    expect((await detail(event.id, unpaid.id)).status).toBe('completed')
  })
})

describe('attendees', () => {
  it('lists attendees, edits one, changes its ticket, and cancels it to release the unit', async () => {
    const { event, regular, vip, dateId } = await setUp()
    await buy(event.slug, dateId, regular, 2, 'Budi')
    const list = await attendees(event.id)
    expect(list.total).toBe(2)
    expect(list.items.every((a) => a.status === 'unpaid' && a.ticket === 'Reguler')).toBe(true)
    const [first] = list.items
    const base = `/api/admin/acara/${event.id}/peserta/${first!.id}`

    expect((await call(base, { method: 'PATCH', cookie: admin, body: { name: 'Budi Baru', email: 'b@example.com', phone: '', notes: 'Kursi roda' } })).status).toBe(200)
    expect(await (await call(`/api/acara/${event.id}/peserta/${first!.id}`, { cookie: admin })).json<AttendeeDetail>()).toMatchObject({ name: 'Budi Baru', notes: 'Kursi roda', order_status: 'awaiting_transfer' })

    expect((await call(`${base}/tiket`, { method: 'POST', cookie: admin, body: { ticket_type_id: vip.id } })).status).toBe(200)
    expect(await remaining(event.slug, dateId, regular.id)).toBe(2)
    expect(await remaining(event.slug, dateId, vip.id)).toBe(0)
    const order = await detail(event.id, first!.order_id)
    expect(order.items.map((i) => [i.name, i.quantity, i.unit_price])).toEqual([['Reguler', 1, 50_000], ['VIP', 1, 50_000]])
    expect(order.total).toBe(100_000)
    // VIP is now full: moving the other attendee there needs an override.
    const second = list.items[1]!
    const full = await call(`/api/admin/acara/${event.id}/peserta/${second.id}/tiket`, { method: 'POST', cookie: admin, body: { ticket_type_id: vip.id } })
    expect(await full.json()).toMatchObject({ full: true })

    expect((await call(`${base}/batal`, { method: 'POST', cookie: admin })).status).toBe(200)
    expect(await remaining(event.slug, dateId, vip.id)).toBe(1)
    expect((await call(`${base}/batal`, { method: 'POST', cookie: admin })).status).toBe(409)
    expect((await attendees(event.id, '?status=cancelled')).total).toBe(1)
    expect((await attendees(event.id, `?tiket=${regular.id}`)).total).toBe(1)

    const csv = await (await call(`/api/acara/${event.id}/peserta/ekspor`, { cookie: admin })).text()
    expect(csv.trim().split('\r\n')).toHaveLength(3)
  })

  it('lets the buyer rename attendees until the date starts', async () => {
    const { event, regular, dateId } = await setUp()
    const { code, token } = await buy(event.slug, dateId, regular, 2)
    const order = await publicOrder(code, token)
    expect(order.names_editable).toBe(true)
    const rename = (attendees: unknown) => call(`/api/publik/pesanan/${code}/peserta?t=${token}`, { method: 'PUT', body: { attendees } })
    expect((await rename([{ code: order.attendees[0]!.code, name: 'Ani' }])).status).toBe(200)
    expect((await publicOrder(code, token)).attendees.map((a) => a.name)).toEqual(['Ani', 'Budi 2'])
    expect((await call(`/api/publik/pesanan/${code}/peserta?t=wrong`, { method: 'PUT', body: { attendees: [{ code: order.attendees[0]!.code, name: 'X' }] } })).status).toBe(404)
    expect((await rename([{ code: 'ZZZZZZZZZZ', name: 'X' }])).status).toBe(409)

    await sql((db) => db.exec(`UPDATE event_dates SET starts_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`, dateId))
    expect((await publicOrder(code, token)).names_editable).toBe(false)
    expect((await rename([{ code: order.attendees[0]!.code, name: 'Lagi' }])).status).toBe(409)
  })
})

import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, EventStats, OrganizerDashboard, Report, TicketCategory, TicketType } from './contract'
import { dashboardRanges, eventRanges } from './reports'
import { fromUtc } from './recurrence'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const sql = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => query(state.storage.sql))

const TICKET = { description: '', kind: 'ticket', price_type: 'paid', min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }
const today = () => fromUtc(new Date().toISOString(), 'Asia/Jakarta').day
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

/**
 * A live event with Reguler (Rp50.000) and VIP (free); a cash order of 2 Reguler (refunded Rp20.000), a free VIP order,
 * a cash order paid 10 days ago, and an unpaid one (not a sale). One attendee checked in.
 */
async function setUp() {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Konser', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (body: Record<string, unknown>) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, ...body } })).json<TicketType>()
  const regular = await save({ name: 'Reguler', price: 50_000, quantity: 20 })
  const vip = await save({ name: 'VIP', price_type: 'free', price: 0, quantity: 5 })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  const dateId = event.single_date!.id
  const order = async (ticket: TicketType, quantity: number, payment: string, name: string) =>
    (await (await call(`/api/admin/acara/${event.id}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: dateId, items: [{ ticket_type_id: ticket.id, quantity }], name, email: '', phone: '', payment } })).json<{ id: number }>()).id
  const cash = await order(regular, 2, 'cash', 'Budi')
  await order(vip, 1, 'free', 'Sari')
  const old = await order(regular, 1, 'cash', 'Lama')
  await order(regular, 1, 'unpaid', 'Belum')
  await call(`/api/admin/acara/${event.id}/pesanan/${cash}/refund`, { method: 'POST', cookie: admin, body: { amount: 20_000 } })
  const tenDaysAgo = daysAgo(10)
  await sql((s) => {
    s.exec('UPDATE event_orders SET paid_at = ?, completed_at = ? WHERE id = ?', tenDaysAgo, tenDaysAgo, old)
    const list = s.exec<{ id: number }>('SELECT id FROM event_checkin_lists WHERE event_id = ?', event.id).one().id
    const attendee = s.exec<{ id: number }>('SELECT id FROM event_attendees WHERE order_id = ? LIMIT 1', cash).one().id
    s.exec(`INSERT INTO event_checkins (list_id, attendee_id, action) VALUES (?, ?, 'in')`, list, attendee)
  })
  return { event, regular, vip, dateId }
}

describe('periods', () => {
  it('compares the period with the one just before it', () => {
    expect(dashboardRanges('hari-ini', '2030-03-01')).toEqual({ current: { from: '2030-03-01', to: '2030-03-01' }, previous: { from: '2030-02-28', to: '2030-02-28' } })
    expect(dashboardRanges('7-hari', '2030-03-07')).toEqual({ current: { from: '2030-03-01', to: '2030-03-07' }, previous: { from: '2030-02-22', to: '2030-02-28' } })
    expect(dashboardRanges('tahun-ini', '2028-02-29')).toEqual({ current: { from: '2028-01-01', to: '2028-02-29' }, previous: { from: '2027-01-01', to: '2027-02-28' } })
  })

  it('runs an event period from its first sale, up to today', () => {
    expect(eventRanges('semua', '2030-03-20', '2030-03-01', '2030-04-01')).toEqual({ current: { from: '2030-03-01', to: '2030-03-20' }, previous: null })
    expect(eventRanges('semua', '2030-06-01', '2030-03-01', '2030-04-01').current).toEqual({ from: '2030-03-01', to: '2030-04-01' })
    expect(eventRanges('awal-7', '2030-03-20', '2030-03-01', '2030-04-01').current).toEqual({ from: '2030-03-01', to: '2030-03-07' })
    expect(eventRanges('awal-30', '2030-03-05', '2030-03-01', '2030-04-01').current).toEqual({ from: '2030-03-01', to: '2030-03-05' })
    expect(eventRanges('akhir-7', '2030-03-20', '2030-03-01', '2030-04-01')).toEqual({ current: { from: '2030-03-14', to: '2030-03-20' }, previous: { from: '2030-03-07', to: '2030-03-13' } })
  })
})

describe('organizer dashboard', () => {
  it('starts empty, with the first-run checklist', async () => {
    const data = await (await call('/api/acara/dasbor', { cookie: admin })).json<OrganizerDashboard>()
    expect(data).toMatchObject({ has_events: false, setup: { profile: false, payments: false }, upcoming: [], recent: [] })
    expect(data.current.gross).toBe(0)
    expect(data.series).toHaveLength(30)
    expect(data.to).toBe(today())
  })

  it('counts sales in the period against the period before, with the next dates and latest orders', async () => {
    const { event, dateId } = await setUp()
    const data = await (await call('/api/acara/dasbor?periode=7-hari', { cookie: admin })).json<OrganizerDashboard>()
    expect(data.current).toEqual({ gross: 100_000, orders: 2, tickets: 3, attendees: 3, tax: 0, fee: 0, refunded: 20_000 })
    expect(data.previous).toMatchObject({ gross: 50_000, orders: 1, tickets: 1 })
    expect(data.series).toHaveLength(7)
    expect(data.series.at(-1)).toEqual({ day: today(), gross: 100_000, orders: 2 })
    expect(data.upcoming).toEqual([expect.objectContaining({ event_id: event.id, date_id: dateId, title: 'Konser', sold: 5 })])
    expect(data.recent.map((o) => o.name)).toEqual(['Belum', 'Lama', 'Sari', 'Budi'])
    expect(data.has_events).toBe(true)

    const year = await (await call('/api/acara/dasbor?periode=90-hari', { cookie: admin })).json<OrganizerDashboard>()
    expect(year.current.orders).toBe(3)
    expect(year.bucket).toBe('day')
  })
})

describe('event dashboard', () => {
  it('shows the whole event, the last days against the days before, and one date', async () => {
    const { event, dateId } = await setUp()
    const all = await (await call(`/api/acara/${event.id}/statistik`, { cookie: admin })).json<EventStats>()
    expect(all.current).toMatchObject({ gross: 150_000, orders: 3, tickets: 4, refunded: 20_000 })
    expect(all.previous).toBeNull()
    expect(all.series).toHaveLength(11)
    expect(all.checkin).toEqual({ attendees: 5, checked_in: 1 })
    expect(all.recent).toHaveLength(4)

    const week = await (await call(`/api/acara/${event.id}/statistik?periode=akhir-7`, { cookie: admin })).json<EventStats>()
    expect(week.current.gross).toBe(100_000)
    expect(week.previous?.gross).toBe(50_000)

    const first = await (await call(`/api/acara/${event.id}/statistik?periode=awal-7`, { cookie: admin })).json<EventStats>()
    expect(first.current.gross).toBe(50_000)

    const date = await (await call(`/api/acara/${event.id}/statistik?tanggal=${dateId}`, { cookie: admin })).json<EventStats>()
    expect(date.current.orders).toBe(3)
    expect(date.recent).toEqual([])
    expect((await call(`/api/acara/${event.id}/statistik?tanggal=${dateId + 99}`, { cookie: admin }).then((r) => r.json<EventStats>())).current.orders).toBe(0)
    expect((await call('/api/acara/9999/statistik', { cookie: admin })).status).toBe(404)
  })
})

describe('reports', () => {
  it('reports per ticket, per day, and per date, with CSV', async () => {
    const { event } = await setUp()
    const tickets = await (await call(`/api/acara/${event.id}/laporan/tiket`, { cookie: admin })).json<Report>()
    expect(tickets.rows).toEqual([
      expect.objectContaining({ name: 'Reguler', kind: 'Tiket', units: 3, orders: 2, sales: 150_000, total: 150_000 }),
      expect.objectContaining({ name: 'VIP', units: 1, orders: 1, sales: 0 }),
    ])
    expect(tickets.total).toMatchObject({ name: 'Total', units: 4, orders: null, sales: 150_000 })

    const recent = await (await call(`/api/acara/${event.id}/laporan/tiket?dari=${today()}`, { cookie: admin })).json<Report>()
    expect(recent.rows[0]).toMatchObject({ units: 2, orders: 1 })

    const daily = await (await call(`/api/acara/${event.id}/laporan/harian`, { cookie: admin })).json<Report>()
    expect(daily.rows).toHaveLength(2)
    expect(daily.rows[0]).toMatchObject({ day: today(), orders: 2, gross: 100_000, refunded: 20_000, net: 80_000 })
    expect(daily.total).toMatchObject({ gross: 150_000, net: 130_000 })

    const dates = await (await call(`/api/acara/${event.id}/laporan/tanggal`, { cookie: admin })).json<Report>()
    expect(dates.rows).toEqual([expect.objectContaining({ status: 'Aktif', sold: 5, orders: 3, sales: 130_000, attendees: 5, checked_in: 1, rate: 0.2 })])

    const csv = await call(`/api/acara/${event.id}/laporan/harian/ekspor`, { cookie: admin })
    expect(csv.headers.get('content-type')).toContain('text/csv')
    const lines = (await csv.text()).split('\r\n')
    expect(lines[0]).toBe('﻿Tanggal,Pesanan,Tiket,Penjualan kotor (Rp),Diskon (Rp),Pajak (Rp),Biaya (Rp),Refund (Rp),Setelah refund (Rp)')
    expect(lines[3]).toBe('Total,3,4,150000,0,0,0,20000,130000')
    expect((await (await call(`/api/acara/${event.id}/laporan/tanggal/ekspor`, { cookie: admin })).text()).split('\r\n')[0]).toContain('Kehadiran (%)')

    expect((await call(`/api/acara/${event.id}/laporan/tidak-ada`, { cookie: admin })).status).toBe(404)
    expect((await call(`/api/acara/${event.id}/laporan/tiket?dari=2030-02-30`, { cookie: admin })).status).toBe(400)
    expect((await call(`/api/acara/${event.id}/laporan/tiket?dari=2030-03-02&sampai=2030-03-01`, { cookie: admin })).status).toBe(400)
    expect((await call('/api/acara/9999/laporan/tiket', { cookie: admin })).status).toBe(404)
  })

  it('reports across events', async () => {
    const { event } = await setUp()
    await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Kosong', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-06-01T19:00' } })

    const revenue = await (await call('/api/laporan/pendapatan', { cookie: admin })).json<Report>()
    expect(revenue.total).toMatchObject({ orders: 3, gross: 150_000, refunded: 20_000 })

    const events = await (await call('/api/laporan/acara', { cookie: admin })).json<Report>()
    expect(events.rows.map((r) => r.title)).toEqual(['Konser', 'Kosong'])
    expect(events.rows[0]).toMatchObject({ status: 'Aktif', orders: 3, gross: 150_000, net: 130_000, attendees: 5, checked_in: 1, rate: 0.2 })
    expect(events.rows[1]).toMatchObject({ orders: 0, rate: null })
    const recent = await (await call(`/api/laporan/acara?dari=${today()}`, { cookie: admin })).json<Report>()
    expect(recent.rows).toEqual([expect.objectContaining({ title: 'Konser', orders: 2 })])

    const checkin = await (await call('/api/laporan/checkin?dari=2030-05-01&sampai=2030-05-01', { cookie: admin })).json<Report>()
    expect(checkin.rows).toEqual([expect.objectContaining({ event: 'Konser', attendees: 5, checked_in: 1, absent: 4, rate: 0.2 })])
    expect(checkin.total).toMatchObject({ attendees: 5, rate: 0.2 })
    expect((await (await call('/api/laporan/checkin?dari=2030-05-02', { cookie: admin })).json<Report>()).rows.map((r) => r.event)).toEqual(['Kosong'])

    expect((await call('/api/laporan/acara/ekspor', { cookie: admin })).headers.get('content-disposition')).toContain('laporan-acara-')
    expect((await call('/api/laporan/promo', { cookie: admin })).status).toBe(404)
    expect((await call('/api/laporan/acara')).status).toBe(401)
    expect(event.id).toBeGreaterThan(0)
  })
})

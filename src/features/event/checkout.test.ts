import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, PublicEvent, PublicOrder, TicketCategory, TicketType } from './contract'
import type { PublicCategory } from './checkout'
import type { ScheduleDate } from './dates'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const sql = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => query(state.storage.sql))

/** A live one-off event in 2030 with the given tickets (and date capacity). */
async function liveEvent(tickets: Record<string, unknown>[], capacity: number | null = null) {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: `Acara ${Math.random()}`, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const created: TicketType[] = []
  for (const ticket of tickets) {
    const response = await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: {
      category_id: category!.id, name: 'Tiket', description: '', kind: 'ticket', price_type: 'free', price: 0, min_donation: 0, quantity: null, quantity_scope: 'per_date',
      min_per_order: 1, max_per_order: 10, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [], ...ticket,
    } })
    expect(response.status).toBe(201)
    created.push(await response.json<TicketType>())
  }
  if (capacity !== null) {
    await call(`/api/admin/acara/${event.id}/jadwal/${event.single_date!.id}`, { method: 'PUT', cookie: admin, body: { starts_at: '2030-05-01T19:00', ends_at: '2030-05-01T21:00', label: null, capacity } })
  }
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return { event, tickets: created, dateId: event.single_date!.id }
}

const reserve = (slug: string, body: Record<string, unknown>) => call(`/api/publik/acara/${slug}/pesan`, { method: 'POST', body })
const order = async (code: string, token: string) => (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()
const details = (code: string, token: string, attendees: number) => call(`/api/publik/pesanan/${code}/data?t=${token}`, { method: 'PUT', body: {
  name: 'Siti Aminah', email: 'Siti@Example.com', phone: '0812-3456-7890', attendees: Array.from({ length: attendees }, (_, i) => ({ name: `Peserta ${i + 1}`, email: '', phone: '' })),
} })

describe('public event page data', () => {
  it('shows a live event and its tickets to anyone, a draft only to signed-in staff with ?pratinjau', async () => {
    const { event, dateId } = await liveEvent([{ name: 'Umum' }])
    const shown = await (await call(`/api/publik/acara/${event.slug}`)).json<PublicEvent>()
    expect(shown).toMatchObject({ title: event.title, dates: [{ id: dateId, remaining: null }] })
    expect(JSON.stringify(shown)).not.toContain('online_url')
    const categories = await (await call(`/api/publik/acara/${event.slug}/tiket?tanggal=${dateId}`)).json<PublicCategory[]>()
    expect(categories[0]!.tickets.map((t) => [t.name, t.state])).toEqual([['Umum', 'available']])

    await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'draft' } })
    expect((await call(`/api/publik/acara/${event.slug}`)).status).toBe(404)
    expect((await call(`/api/publik/acara/${event.slug}?pratinjau`)).status).toBe(404)
    expect((await call(`/api/publik/acara/${event.slug}?pratinjau`, { cookie: admin })).status).toBe(200)
    expect((await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: 1, quantity: 1 }] })).status).toBe(404)
  })

  it('hides hidden, promo-only, and date-hidden tickets, and cannot reserve them', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Buka' }, { name: 'Rahasia', hidden: true }, { name: 'Promo', requires_promo: true }, { name: 'Tanggal' }])
    await call(`/api/admin/acara/${event.id}/jadwal/${dateId}/tiket`, { method: 'PUT', cookie: admin, body: { settings: [{ ticket_type_id: tickets[3]!.id, hidden: true, price: null, quantity: null }] } })
    const categories = await (await call(`/api/publik/acara/${event.slug}/tiket?tanggal=${dateId}`)).json<PublicCategory[]>()
    expect(categories.flatMap((c) => c.tickets.map((t) => t.name))).toEqual(['Buka'])
    for (const ticket of tickets.slice(1)) expect((await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: ticket.id, quantity: 1 }] })).status).toBe(409)
  })
})

describe('reserving', () => {
  it('reserves, takes the buyer and attendee details, and completes a free order with one attendee per ticket', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Gratis', max_per_order: 4 }, { name: 'Kaos', kind: 'product' }])
    const response = await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity: 2 }, { ticket_type_id: tickets[1]!.id, quantity: 1 }] })
    expect(response.status).toBe(201)
    const { code, token } = await response.json<{ code: string; token: string }>()
    expect(code).toMatch(/^AC-[A-Z2-9]{6}$/)
    const reserved = await order(code, token)
    expect(reserved).toMatchObject({ status: 'reserved', total: 0, slots: [{ ticket: 'Gratis' }, { ticket: 'Gratis' }] })
    expect(reserved.reserved_until).not.toBeNull()

    expect((await details(code, token, 1)).status).toBe(400)
    const done = await (await details(code, token, 2)).json<PublicOrder>()
    expect(done).toMatchObject({ status: 'completed', email: 'siti@example.com', phone: '6281234567890', reserved_until: null })
    expect(done.attendees.map((a) => [a.name, a.ticket])).toEqual([['Peserta 1', 'Gratis'], ['Peserta 2', 'Gratis']])
    expect(done.attendees[0]!.code).toMatch(/^[A-Z2-9]{10}$/)
    expect((await details(code, token, 2)).status).toBe(409)
    expect((await call(`/api/publik/pesanan/${code}?t=wrong`)).status).toBe(404)
  })

  it('never sells past a ticket quantity, even with simultaneous buyers', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Terbatas', quantity: 3 }])
    const item = (quantity: number) => ({ date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity }] })
    expect((await reserve(event.slug, item(2))).status).toBe(201)
    const over = await reserve(event.slug, item(2))
    expect(over.status).toBe(409)
    expect((await over.json<{ error: string }>()).error).toBe('Terbatas tinggal 1.')
    const race = await Promise.all([reserve(event.slug, item(1)), reserve(event.slug, item(1)), reserve(event.slug, item(1))])
    expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409])
    const view = await (await call(`/api/publik/acara/${event.slug}/tiket?tanggal=${dateId}`)).json<PublicCategory[]>()
    expect(view[0]!.tickets[0]).toMatchObject({ remaining: 0, state: 'sold_out' })
  })

  it('counts seats of every ticket against the date capacity, but not products', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'A' }, { name: 'B' }, { name: 'Parkir', kind: 'product' }], 3)
    const ok = await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity: 2 }, { ticket_type_id: tickets[2]!.id, quantity: 5 }] })
    expect(ok.status).toBe(201)
    const full = await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: tickets[1]!.id, quantity: 2 }] })
    expect((await full.json<{ error: string }>()).error).toMatch(/tinggal 1/)
    expect((await (await call(`/api/publik/acara/${event.slug}`)).json<PublicEvent>()).dates[0]!.remaining).toBe(1)
  })

  it('applies per-order limits, tiers released in order, and donation minimums', async () => {
    const { event, tickets, dateId } = await liveEvent([
      { name: 'Paket', min_per_order: 2, max_per_order: 3 },
      { name: 'Bertingkat', price_type: 'tiered', release_tiers_in_order: true, tiers: [{ name: 'Early', price: 0, quantity: 1 }, { name: 'Normal', price: 0, quantity: null }] },
      { name: 'Infaq', price_type: 'donation', min_donation: 0 },
    ])
    const error = async (items: unknown[]) => (await (await reserve(event.slug, { date_id: dateId, items })).json<{ error?: string }>()).error
    expect(await error([{ ticket_type_id: tickets[0]!.id, quantity: 1 }])).toBe('Minimal 2 Paket per pesanan.')
    expect(await error([{ ticket_type_id: tickets[0]!.id, quantity: 4 }])).toBe('Maksimal 3 Paket per pesanan.')
    const [early, normal] = tickets[1]!.tiers
    expect(await error([{ ticket_type_id: tickets[1]!.id, tier_id: normal!.id, quantity: 1 }])).toMatch(/sudah tidak tersedia/)
    expect(await error([{ ticket_type_id: tickets[1]!.id, tier_id: early!.id, quantity: 1 }])).toBeUndefined()
    expect(await error([{ ticket_type_id: tickets[1]!.id, tier_id: normal!.id, quantity: 1 }])).toBeUndefined()
    expect(await error([{ ticket_type_id: tickets[2]!.id, quantity: 1, amount: 0 }])).toBeUndefined()
  })

  it('releases units when the buyer cancels or the reservation expires', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Satu', quantity: 1 }])
    const item = { date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity: 1 }] }
    const first = await (await reserve(event.slug, item)).json<{ code: string; token: string }>()
    expect((await reserve(event.slug, item)).status).toBe(409)
    expect((await call(`/api/publik/pesanan/${first.code}/batal?t=${first.token}`, { method: 'POST' })).status).toBe(200)
    const second = await (await reserve(event.slug, item)).json<{ code: string; token: string }>()

    // Time runs out: the order reads as expired at once, its unit is free, and the alarm records it.
    await sql((db) => db.exec(`UPDATE event_orders SET reserved_until = '2000-01-01T00:00:00.000Z' WHERE code = ?`, second.code))
    expect((await order(second.code, second.token)).status).toBe('expired')
    expect((await details(second.code, second.token, 1)).status).toBe(409)
    expect((await reserve(event.slug, item)).status).toBe(201)
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (instance) => (instance as unknown as { alarm(): Promise<void> }).alarm())
    expect(await sql((db) => db.exec<{ status: string }>('SELECT status FROM event_orders WHERE code = ?', second.code).one().status)).toBe('expired')
  })

  it('asks for payment on a paid order (phase 3) instead of completing it', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Berbayar', price_type: 'paid', price: 50_000 }])
    const { code, token } = await (await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity: 1 }] })).json<{ code: string; token: string }>()
    expect((await order(code, token)).total).toBe(50_000)
    expect((await details(code, token, 1)).status).toBe(409)
  })
})

describe('after the order', () => {
  it('finds an order by code and email or WhatsApp, serves its .ics, and protects tickets and events with orders', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Gratis' }])
    const { code, token } = await (await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity: 1 }] })).json<{ code: string; token: string }>()
    await details(code, token, 1)
    const lookup = (contact: string) => call('/api/publik/cek-pesanan', { method: 'POST', body: { code: code.toLowerCase(), contact } })
    expect(await (await lookup('siti@example.com')).json()).toEqual({ url: `/pesanan/${code}?t=${token}` })
    expect((await lookup('+62 812 3456 7890')).status).toBe(200)
    expect((await lookup('orang@lain.id')).status).toBe(404)

    const ics = await call(`/api/publik/pesanan/${code}/kalender?t=${token}`)
    expect(ics.headers.get('Content-Type')).toContain('text/calendar')
    expect(await ics.text()).toContain('DTSTART:20300501T120000Z')

    expect((await call(`/api/admin/acara/${event.id}/tiket/${tickets[0]!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    expect((await call(`/api/admin/acara/${event.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    const dates = await (await call(`/api/acara/${event.id}/jadwal`, { cookie: admin })).json<ScheduleDate[]>()
    expect(dates[0]).toMatchObject({ sold: 1, orders: 1 })
  })

  it('limits how often one caller may reserve', async () => {
    const { event, tickets, dateId } = await liveEvent([{ name: 'Gratis' }])
    const statuses: number[] = []
    for (let i = 0; i < 21; i++) statuses.push((await reserve(event.slug, { date_id: dateId, items: [{ ticket_type_id: tickets[0]!.id, quantity: 1 }] })).status)
    expect(statuses.filter((s) => s === 201)).toHaveLength(20)
    expect(statuses.at(-1)).toBe(429)
  })
})

describe('server-rendered public pages', () => {
  const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })

  it('lists live events on /, renders the event page with its tags, and keeps drafts out', async () => {
    const { event } = await liveEvent([{ name: 'Gratis' }])
    await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { description: 'Belajar <menulis> bersama.' } })
    expect(await (await html('/')).text()).toContain(`/acara/${event.slug}`)
    const page = await html(`/acara/${event.slug}`)
    expect(page.status).toBe(200)
    const text = await page.text()
    expect(text).toContain(`<meta property="og:title" content="${event.title}"/>`)
    expect(text).toContain('Belajar &lt;menulis&gt; bersama.')
    expect(text).toContain('id="event-root" data-page="event"')
    expect(await (await html('/sitemap.xml')).text()).toContain(`/acara/${event.slug}</loc>`)

    await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'draft' } })
    expect((await html(`/acara/${event.slug}`)).status).toBe(404)
    expect((await html(`/acara/${event.slug}?pratinjau`, admin)).status).toBe(200)
    expect(await (await html('/')).text()).not.toContain(`/acara/${event.slug}`)
  })
})

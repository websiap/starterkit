import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, EventSummary, TicketCategory, TicketType } from './contract'
import type { ScheduleDate } from './dates'
import { ticketCounts } from './app/setup'
import { priceLabel } from './app/tickets/status'
import { entryLabel } from './format'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The price on an event's card on the front page: the cheapest ticket a visitor can buy now or later.
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const post = (path: string, body: unknown, method = 'POST') => call(`/api/admin/acara${path}`, { method, cookie: admin, body })
const PAID = { price_type: 'paid', price: 125_000 }
const SHIRT = { name: 'Kaos', kind: 'product', price_type: 'paid', price: 45_000 }
const TIERS = [{ name: 'Early bird', price: 50_000, quantity: 1, hidden: false }, { name: 'Normal', price: 80_000, quantity: 5, hidden: false }]

async function addTicket(event: EventDetail, ticket: Record<string, unknown>) {
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const response = await post(`/${event.id}/tiket`, { category_id: category!.id, name: 'Tiket', description: '', kind: 'ticket', price_type: 'free', price: 0, min_donation: 0, quantity: null, quantity_scope: 'per_date',
    min_per_order: 1, max_per_order: 10, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [], ...ticket })
  expect(response.status).toBe(201)
  return response.json<TicketType>()
}
async function liveEvent(tickets: Record<string, unknown>[], input: Record<string, unknown> = { kind: 'single', starts_at: '2030-05-01T19:00' }) {
  const event = await (await post('', { title: 'Acara uji', timezone: 'Asia/Jakarta', ...input })).json<EventDetail>()
  const added: TicketType[] = []
  for (const ticket of tickets) added.push(await addTicket(event, ticket))
  await post(`/${event.id}/status`, { status: 'live' })
  return { event, tickets: added, dateId: event.single_date?.id ?? 0 }
}
/** The price line of the only card, or null without one. */
async function card() {
  const html = await (await call('/', { headers: { 'Content-Type': 'text/html' } })).text()
  expect(html).toContain('Acara uji')
  return /<p class="mt-auto pt-2 text-sm font-medium">(.*?)<\/p>/.exec(html)?.[1] ?? null
}
async function buy(slug: string, dateId: number, item: Record<string, unknown>) {
  const response = await call(`/api/publik/acara/${slug}/pesan`, { method: 'POST', body: { date_id: dateId, items: [item] } })
  expect(response.status).toBe(201)
}

describe('the price on the front page', () => {
  it('does not count products', async () => {
    const { event } = await liveEvent([PAID, SHIRT])
    expect(await card()).toBe('Mulai Rp125.000')
    const [listed] = await (await call('/api/acara?tab=mendatang', { cookie: admin })).json<EventSummary[]>()
    expect(ticketCounts(listed!)).toBe('1 jenis tiket · 1 produk')
    expect(event.slug).toBe(listed!.slug)
  })

  it('shows none when only products are left', async () => {
    await liveEvent([SHIRT])
    expect(await card()).toBeNull()
  })

  it.each<[string, Record<string, unknown>]>([
    ['hidden', { hidden: true }], ['promo-only', { requires_promo: true }], ['paused', { paused: true }],
    ['ended', { sale_ends_at: '2020-01-01T08:00' }], ['not announced yet', { sale_starts_at: '2030-04-01T08:00', hide_before_sale: true }],
  ])('leaves out a cheaper ticket that is %s', async (_, state) => {
    await liveEvent([PAID, { price_type: 'paid', price: 10_000, ...state }])
    expect(await card()).toBe('Mulai Rp125.000')
  })

  it('leaves out a hidden category, and counts a ticket that goes on sale later', async () => {
    const { event } = await liveEvent([{ ...PAID, sale_starts_at: '2030-04-01T08:00' }])
    expect(await card()).toBe('Mulai Rp125.000')
    const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
    expect((await post(`/${event.id}/kategori/${category!.id}`, { name: 'Tiket', description: '', hidden: true }, 'PUT')).status).toBe(200)
    expect(await card()).toBeNull()
  })

  it('leaves out what sold out, and counts it again when a hold lapses', async () => {
    const { event, tickets, dateId } = await liveEvent([PAID, { price_type: 'paid', price: 20_000, quantity: 1 }])
    expect(await card()).toBe('Mulai Rp20.000')
    await buy(event.slug, dateId, { ticket_type_id: tickets[1]!.id, quantity: 1 })
    expect(await card()).toBe('Mulai Rp125.000')
    const later = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) =>
      (await import('./checkout')).organizerPage(state.storage.sql, 'x', new Date(Date.now() + 86_400_000).toISOString()))
    expect(later.upcoming[0]!.prices).toEqual({ free: false, donation: null, paid: 20_000 })
  })

  it('takes the next tier once the cheapest sold out, on the card and in the team\'s label', async () => {
    const { event, tickets, dateId } = await liveEvent([{ price_type: 'tiered', release_tiers_in_order: true, tiers: TIERS }])
    expect(await card()).toBe('Mulai Rp50.000')
    await buy(event.slug, dateId, { ticket_type_id: tickets[0]!.id, tier_id: tickets[0]!.tiers[0]!.id, quantity: 1 })
    expect(await card()).toBe('Mulai Rp80.000')
    expect(priceLabel({ ...tickets[0]!, tiers: [{ ...TIERS[0]!, hidden: true }, TIERS[1]!] })).toBe('Mulai Rp80.000')
  })

  it('looks at every coming date of a repeating event: its own prices, closed tickets, and full dates', async () => {
    const { event, tickets } = await liveEvent([{ ...PAID, quantity: 1 }, { price_type: 'paid', price: 300_000 }], { kind: 'recurring' })
    const rule = { frequency: 'weekly', interval: 1, days_of_week: ['sun'], times: [{ time: '06:30', duration_minutes: 120 }], start: '2030-05-01', until: '2030-05-20', excluded_dates: [], default_capacity: null }
    expect((await post(`/${event.id}/jadwal/aturan`, rule, 'PUT')).status).toBe(200)
    const dates = await (await call(`/api/acara/${event.id}/jadwal`, { cookie: admin })).json<ScheduleDate[]>()
    expect(dates.length).toBeGreaterThan(1)
    expect(await card()).toBe('Mulai Rp125.000')
    const setting = async (patch: Record<string, unknown>) => expect((await post(`/${event.id}/jadwal/${dates[1]!.id}/tiket`, { settings: [{ ticket_type_id: tickets[0]!.id, hidden: false, price: 90_000, quantity: null, ...patch }] }, 'PUT')).status).toBe(200)
    await setting({})
    expect(await card()).toBe('Mulai Rp90.000')
    await buy(event.slug, dates[1]!.id, { ticket_type_id: tickets[0]!.id, quantity: 1 })
    expect(await card()).toBe('Mulai Rp125.000')
    await setting({ quantity: 5 })
    expect(await card()).toBe('Mulai Rp90.000')
    await setting({ quantity: 5, hidden: true })
    expect(await card()).toBe('Mulai Rp125.000')
  })

  it('tells free tickets and donations apart from a price', async () => {
    const { event } = await liveEvent([{ price_type: 'donation', min_donation: 10_000 }])
    expect(await card()).toBe('Donasi mulai Rp10.000')
    await addTicket(event, PAID)
    expect(await card()).toBe('Mulai Rp10.000')
    await addTicket(event, {})
    expect(await card()).toBe('Ada tiket gratis')
    expect(entryLabel({ free: true, donation: null, paid: null })).toBe('Gratis')
    expect(entryLabel({ free: false, donation: 0, paid: 125_000 })).toBe('Donasi bebas')
  })
})

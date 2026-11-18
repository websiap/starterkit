import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, TicketCategory, TicketType } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
let event: EventDetail
let categories: () => Promise<TicketCategory[]>

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Konser Amal', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  categories = async () => (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
})

const base = (categoryId: number, patch: Record<string, unknown> = {}) => ({
  category_id: categoryId, name: 'Reguler', description: '', kind: 'ticket', price_type: 'paid', price: 50_000, min_donation: 0,
  quantity: 100, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [], ...patch,
})
const create = async (body: Record<string, unknown>) => call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body })

describe('tickets', () => {
  it('starts with one category and creates tickets in it, with sale times in UTC', async () => {
    const [category] = await categories()
    expect(category).toMatchObject({ name: 'Tiket', tickets: [] })
    const response = await create(base(category!.id, { sale_starts_at: '2030-04-01T08:00', highlighted: true, highlight_note: 'Hampir habis' }))
    expect(response.status).toBe(201)
    expect(await response.json<TicketType>()).toMatchObject({ name: 'Reguler', price: 50_000, sale_starts_at: '2030-04-01T01:00:00.000Z', highlighted: true, hidden: false, sold: 0 })
    expect((await call(`/api/acara/${event.id}`, { cookie: admin }).then((r) => r.json<EventDetail>())).ticket_count).toBe(1)
  })

  it('validates prices, limits, and sale windows', async () => {
    const [category] = await categories()
    const error = async (patch: Record<string, unknown>) => (await (await create(base(category!.id, patch))).json<{ error: string }>()).error
    expect(await error({ price: 0 })).toBe('Isi harga dalam rupiah (lebih dari 0).')
    expect(await error({ min_per_order: 3, max_per_order: 2 })).toMatch(/Batas per pesanan/)
    expect(await error({ sale_starts_at: '2030-04-02T08:00', sale_ends_at: '2030-04-01T08:00' })).toBe('Akhir penjualan harus setelah awal penjualan.')
    expect(await error({ price_type: 'tiered', tiers: [], release_tiers_in_order: true })).toBe('Tambahkan setidaknya satu tingkat harga.')
    expect(await error({ price_type: 'tiered', release_tiers_in_order: true, tiers: [{ name: 'Early', price: 30_000, quantity: null }, { name: 'Normal', price: 50_000, quantity: null }] })).toMatch(/berurutan/)
    expect((await create(base(category!.id, { price_type: 'free', price: 0 }))).status).toBe(201)
  })

  it('keeps, renames, and removes tiers on update', async () => {
    const [category] = await categories()
    const ticket = await (await create(base(category!.id, { price_type: 'tiered', tiers: [{ name: 'Early bird', price: 30_000, quantity: 20 }, { name: 'Normal', price: 50_000, quantity: null }] }))).json<TicketType>()
    const [early] = ticket.tiers
    const updated = await (await call(`/api/admin/acara/${event.id}/tiket/${ticket.id}`, { method: 'PUT', cookie: admin, body: base(category!.id, { price_type: 'tiered', tiers: [{ ...early, name: 'Super early' }] }) })).json<TicketType>()
    expect(updated.tiers).toEqual([{ id: early!.id, name: 'Super early', price: 30_000, quantity: 20, hidden: false }])
  })

  it('duplicates, sorts, and deletes tickets; categories too, but never the last one', async () => {
    const [category] = await categories()
    const first = await (await create(base(category!.id, { name: 'A' }))).json<TicketType>()
    const copy = await (await call(`/api/admin/acara/${event.id}/tiket/${first.id}/duplikat`, { method: 'POST', cookie: admin })).json<TicketType>()
    expect(copy.name).toBe('A (salinan)')
    await call(`/api/admin/acara/${event.id}/tiket/urutan`, { method: 'POST', cookie: admin, body: { ids: [copy.id, first.id] } })
    expect((await categories())[0]!.tickets.map((t) => t.id)).toEqual([copy.id, first.id])
    expect((await call(`/api/admin/acara/${event.id}/tiket/${copy.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)

    expect((await call(`/api/admin/acara/${event.id}/kategori/${category!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    await call(`/api/admin/acara/${event.id}/kategori`, { method: 'POST', cookie: admin, body: { name: 'Merchandise' } })
    const [, merch] = await categories()
    expect(merch).toMatchObject({ name: 'Merchandise', tickets: [] })
    await call(`/api/admin/acara/${event.id}/kategori/urutan`, { method: 'POST', cookie: admin, body: { ids: [merch!.id, category!.id] } })
    expect((await categories()).map((c) => c.name)).toEqual(['Merchandise', 'Tiket'])
    expect((await call(`/api/admin/acara/${event.id}/kategori/${merch!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
  })

  it('refuses a category of another event and keeps tickets when the event is duplicated', async () => {
    const other = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Lain', kind: 'recurring', timezone: 'Asia/Jakarta' } })).json<EventDetail>()
    const [otherCategory] = await (await call(`/api/acara/${other.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
    expect((await create(base(otherCategory!.id))).status).toBe(400)
    const [category] = await categories()
    await create(base(category!.id, { price_type: 'tiered', tiers: [{ name: 'Early', price: 1, quantity: 1 }] }))
    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    const copied = await (await call(`/api/acara/${copy.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
    expect(copied[0]!.tickets.map((t) => [t.name, t.tiers.map((tier) => tier.name)])).toEqual([['Reguler', ['Early']]])
  })
})

import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDetail, EventSummary, Location } from './contract'
import type { ScheduleDate } from './dates'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const create = async (body: Record<string, unknown>) => {
  const response = await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { timezone: 'Asia/Jakarta', ...body } })
  expect(response.status).toBe(201)
  return response.json<EventDetail>()
}
const single = (title = 'Seminar Literasi') => create({ title, kind: 'single', starts_at: '2030-03-10T09:00', ends_at: '2030-03-10T12:00' })

describe('events', () => {
  it('creates a one-off draft event with its date in UTC, a unique slug, and a default ticket category', async () => {
    const event = await single()
    expect(event).toMatchObject({ slug: 'seminar-literasi', status: 'draft', kind: 'single', date_count: 1 })
    expect(event.single_date).toMatchObject({ starts_at: '2030-03-10T02:00:00.000Z', ends_at: '2030-03-10T05:00:00.000Z' })
    expect((await single()).slug).toBe('seminar-literasi-2')
  })

  it('refuses invalid input with an Indonesian message', async () => {
    const response = await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'X', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-03-10T09:00', ends_at: '2030-03-10T08:00' } })
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toBe('Waktu selesai harus setelah waktu mulai.')
  })

  it('lists events by tab and search; members read, only admins write', async () => {
    const upcoming = await single('Kajian Pekanan')
    const past = await create({ title: 'Bazar Lama', kind: 'single', starts_at: '2020-01-01T09:00' })
    const archived = await single('Arsip Saja')
    await call(`/api/admin/acara/${archived.id}/status`, { method: 'POST', cookie: admin, body: { status: 'archived' } })
    const member = await accountSession(admin)
    const list = async (query: string) => (await (await call(`/api/acara${query}`, { cookie: member })).json<EventSummary[]>()).map((e) => e.id)
    expect(await list('')).toEqual([upcoming.id])
    expect(await list('?tab=berakhir')).toEqual([past.id])
    expect(await list('?tab=arsip')).toEqual([archived.id])
    expect(await list('?q=kajian')).toEqual([upcoming.id])
    expect((await call('/api/admin/acara', { method: 'POST', cookie: member, body: { title: 'X', kind: 'recurring', timezone: 'Asia/Jakarta' } })).status).toBe(403)
  })

  it('updates details, refuses a taken slug, and moves a one-off date', async () => {
    const a = await single('Acara A')
    const b = await single('Acara B')
    const taken = await call(`/api/admin/acara/${b.id}`, { method: 'PATCH', cookie: admin, body: { slug: a.slug } })
    expect(taken.status).toBe(409)
    const updated = await (await call(`/api/admin/acara/${b.id}`, { method: 'PATCH', cookie: admin, body: { title: 'Acara B Baru', slug: 'acara-b-baru', location_type: 'online', online_url: 'https://meet.example/x', starts_at: '2030-04-01T19:00', timezone: 'Asia/Makassar' } })).json<EventDetail>()
    expect(updated).toMatchObject({ title: 'Acara B Baru', slug: 'acara-b-baru', location_type: 'online', timezone: 'Asia/Makassar' })
    expect(updated.single_date).toMatchObject({ starts_at: '2030-04-01T11:00:00.000Z', ends_at: '2030-04-01T13:00:00.000Z' })
  })

  it('publishes, archives, and restores an archived event as a draft', async () => {
    const event = await single()
    const status = async (value: string) => (await (await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: value } })).json<EventDetail>())
    const live = await status('live')
    expect(live.status).toBe('live')
    expect(live.published_at).not.toBeNull()
    expect((await status('archived')).status).toBe('archived')
    expect((await status('live')).status).toBe('draft')
  })

  it('duplicates as a draft copy and deletes', async () => {
    const event = await single()
    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    expect(copy).toMatchObject({ title: 'Seminar Literasi (salinan)', status: 'draft', date_count: 1 })
    expect((await call(`/api/admin/acara/${copy.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`/api/acara/${copy.id}`, { cookie: admin })).status).toBe(404)
  })
})

describe('schedule of a recurring event', () => {
  const rule = { frequency: 'weekly', interval: 1, days_of_week: ['tue'], times: [{ time: '19:30', duration_minutes: 90 }], start: '2030-01-01', count: 4, excluded_dates: [], default_capacity: 50 }
  const dates = async (id: number) => (await call(`/api/acara/${id}/jadwal`, { cookie: admin })).json<ScheduleDate[]>()

  it('generates dates from the rule and keeps hand edits when the rule changes', async () => {
    const event = await create({ title: 'Kelas Mingguan', kind: 'recurring' })
    const saved = await call(`/api/admin/acara/${event.id}/jadwal/aturan`, { method: 'PUT', cookie: admin, body: rule })
    expect(await saved.json()).toMatchObject({ added: 4, removed: 0, truncated: false })
    const first = await dates(event.id)
    expect(first.map((d) => d.starts_at)).toEqual(['2030-01-01T12:30:00.000Z', '2030-01-08T12:30:00.000Z', '2030-01-15T12:30:00.000Z', '2030-01-22T12:30:00.000Z'])
    expect(first[0]).toMatchObject({ capacity: 50, generated: true, customized: false })

    // Edit the second date by hand, then shorten the rule to two dates: the edited one stays.
    await call(`/api/admin/acara/${event.id}/jadwal/${first[1]!.id}`, { method: 'PUT', cookie: admin, body: { starts_at: '2030-01-08T20:00', ends_at: '2030-01-08T21:00', label: 'Sesi khusus', capacity: 20 } })
    const shorter = await (await call(`/api/admin/acara/${event.id}/jadwal/aturan`, { method: 'PUT', cookie: admin, body: { ...rule, count: 1 } })).json()
    expect(shorter).toMatchObject({ added: 0, removed: 2 })
    expect((await dates(event.id)).map((d) => [d.label, d.customized])).toEqual([[null, false], ['Sesi khusus', true]])
  })

  it('adds dates by hand and changes several at once', async () => {
    const event = await create({ title: 'Tur Museum', kind: 'recurring' })
    for (const day of ['2030-02-01', '2030-02-02']) {
      expect((await call(`/api/admin/acara/${event.id}/jadwal`, { method: 'POST', cookie: admin, body: { starts_at: `${day}T10:00`, label: null, capacity: null } })).status).toBe(201)
    }
    const ids = (await dates(event.id)).map((d) => d.id)
    const bulk = (change: Record<string, unknown>) => call(`/api/admin/acara/${event.id}/jadwal/massal`, { method: 'POST', cookie: admin, body: { ids, change } })
    expect(await (await bulk({ action: 'shift', minutes: 60 })).json()).toEqual({ updated: 2 })
    expect(await (await bulk({ action: 'capacity', capacity: 30 })).json()).toEqual({ updated: 2 })
    expect(await (await bulk({ action: 'cancel' })).json()).toEqual({ updated: 2 })
    const after = await dates(event.id)
    expect(after.map((d) => [d.starts_at, d.capacity, d.status])).toEqual([['2030-02-01T04:00:00.000Z', 30, 'cancelled'], ['2030-02-02T04:00:00.000Z', 30, 'cancelled']])
  })

  it('refuses a schedule on a one-off event and keeps its only date', async () => {
    const event = await single()
    expect((await call(`/api/admin/acara/${event.id}/jadwal/aturan`, { method: 'PUT', cookie: admin, body: rule })).status).toBe(409)
    expect((await call(`/api/admin/acara/${event.id}/jadwal/${event.single_date!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
  })
})

describe('locations', () => {
  it('saves, lists, edits, and deletes a location', async () => {
    const created = await (await call('/api/admin/lokasi', { method: 'POST', cookie: admin, body: { name: 'Aula Masjid Raya', address: 'Jl. Merdeka 1', maps_url: 'https://maps.example/a' } })).json<Location>()
    expect(created).toMatchObject({ name: 'Aula Masjid Raya', event_count: 0 })
    expect((await call('/api/admin/lokasi', { method: 'POST', cookie: admin, body: { name: 'X', maps_url: 'javascript:alert(1)' } })).status).toBe(400)
    await call(`/api/admin/lokasi/${created.id}`, { method: 'PUT', cookie: admin, body: { name: 'Aula Utama', address: '', maps_url: '' } })
    expect((await (await call('/api/lokasi', { cookie: admin })).json<Location[]>()).map((l) => l.name)).toEqual(['Aula Utama'])
    expect((await call(`/api/admin/lokasi/${created.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
  })
})

describe('tickets on one date', () => {
  it('hides a ticket and overrides a price on one date, but keeps one ticket available', async () => {
    const event = await create({ title: 'Kelas Renang', kind: 'recurring' })
    await call(`/api/admin/acara/${event.id}/jadwal`, { method: 'POST', cookie: admin, body: { starts_at: '2030-06-01T08:00', label: null, capacity: null } })
    const [date] = await (await call(`/api/acara/${event.id}/jadwal`, { cookie: admin })).json<ScheduleDate[]>()
    const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<{ id: number }[]>()
    const ticket = (name: string) => call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: {
      category_id: category!.id, name, description: '', kind: 'ticket', price_type: 'paid', price: 40_000, quantity: 10, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 4, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [],
    } }).then((r) => r.json<{ id: number }>())
    const adult = await ticket('Dewasa')
    const child = await ticket('Anak')
    const save = (settings: unknown[]) => call(`/api/admin/acara/${event.id}/jadwal/${date!.id}/tiket`, { method: 'PUT', cookie: admin, body: { settings } })

    expect((await save([{ ticket_type_id: adult.id, hidden: true, price: null, quantity: null }, { ticket_type_id: child.id, hidden: true, price: null, quantity: null }])).status).toBe(409)
    const saved = await (await save([{ ticket_type_id: adult.id, hidden: false, price: 35_000, quantity: 5 }, { ticket_type_id: child.id, hidden: true, price: null, quantity: null }])).json<{ name: string; hidden: boolean; price: number | null; quantity: number | null; base_price: number }[]>()
    expect(saved.map((r) => [r.name, r.hidden, r.price, r.quantity, r.base_price])).toEqual([['Dewasa', false, 35_000, 5, 40_000], ['Anak', true, null, null, 40_000]])
    expect((await call(`/api/acara/${event.id}/jadwal/${date!.id}/tiket`, { cookie: admin })).status).toBe(200)
  })
})

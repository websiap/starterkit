import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AttendeeDetail, AttendeeSummary, CheckinApp, CheckinAttendee, CheckinList, CheckinStats, EventDetail, ScanResult, TicketCategory, TicketType } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const TICKET = { description: '', kind: 'ticket', price_type: 'free', price: 0, min_donation: 0, quantity: null, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

/** A live event with a free ticket (Umum) and a paid one (VIP, transfer manual), and one free order of 2 attendees. */
async function setUp(settings: Record<string, unknown> = {}) {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: `Seminar ${Math.random()}`, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T09:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (body: Record<string, unknown>) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, ...body } })).json<TicketType>()
  const umum = await save({ name: 'Umum' })
  const vip = await save({ name: 'VIP', price_type: 'paid', price: 100_000 })
  await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, transfer: true, ...settings } } })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  const free = await buy(event, umum, 2)
  const [list] = await lists(event.id)
  return { event, umum, vip, list: list!, free }
}

async function buy(event: EventDetail, ticket: TicketType, quantity: number, pay = false) {
  const { code, token } = await (await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: event.single_date!.id, items: [{ ticket_type_id: ticket.id, quantity }] } })).json<{ code: string; token: string }>()
  const details = await call(`/api/publik/pesanan/${code}/data?t=${token}`, { method: 'PUT', body: { name: 'Budi', email: 'budi@example.com', phone: '081234567890', attendees: Array.from({ length: quantity }, (_, i) => ({ name: `Tamu ${ticket.name} ${i + 1}`, email: '', phone: '' })) } })
  if (pay) await call(`/api/publik/pesanan/${code}/bayar?t=${token}`, { method: 'POST', body: { method: 'transfer' } })
  const order = await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<{ attendees: { code: string }[] }>()
  expect(details.status).toBe(200)
  return { code, token, attendees: order.attendees.map((a) => a.code) }
}

const lists = async (eventId: number, cookie = admin) => (await call(`/api/acara/${eventId}/checkin`, { cookie })).json<CheckinList[]>()
const login = (code: string, accessCode: string, ip = '203.0.113.9') => call(`/api/publik/checkin/${code}/masuk`, { method: 'POST', body: { code: accessCode, name: 'Rina' }, ip })
const app = (code: string, token: string) => ({
  get: <T>(path: string) => call(`/api/publik/checkin/${code}${path}`, { headers: { 'X-Checkin-Token': token } }).then(async (r) => ({ status: r.status, data: await r.json<T>() })),
  scan: async (ticket: string) => (await call(`/api/publik/checkin/${code}/pindai`, { method: 'POST', body: { code: ticket }, headers: { 'X-Checkin-Token': token } })).json<ScanResult>(),
  set: async (id: number, action: 'in' | 'out') => (await call(`/api/publik/checkin/${code}/peserta/${id}`, { method: 'POST', body: { action }, headers: { 'X-Checkin-Token': token } })).json<ScanResult>(),
})
async function linkSession(list: CheckinList) {
  const response = await login(list.code, list.access_code)
  expect(response.status).toBe(200)
  return app(list.code, (await response.json<{ token: string }>()).token)
}

describe('check-in lists', () => {
  it('gives every event one list for all tickets; Pengelola edit lists, Petugas only read them', async () => {
    const { event, umum, list } = await setUp()
    expect(list).toMatchObject({ name: 'Check-in utama', ticket_type_ids: null, date_id: null, state: 'active', total: 2, checked_in: 0 })
    expect(list.access_code).toMatch(/^\d{6}$/)
    const member = await accountSession(admin)
    expect(await lists(event.id, member)).toHaveLength(1)
    const body = { name: 'Pintu VIP', description: '', ticket_type_ids: [umum.id], date_id: null, opens_at: null, closes_at: null, show_order: false, show_notes: false, show_answers: false }
    expect((await call(`/api/admin/acara/${event.id}/checkin`, { method: 'POST', cookie: member, body })).status).toBe(403)
    expect((await call(`/api/admin/acara/${event.id}/checkin`, { method: 'POST', cookie: admin, body: { ...body, ticket_type_ids: [999_999] } })).status).toBe(400)
    const created = await (await call(`/api/admin/acara/${event.id}/checkin`, { method: 'POST', cookie: admin, body })).json<CheckinList>()
    expect(created).toMatchObject({ name: 'Pintu VIP', ticket_type_ids: [umum.id], total: 2 })
    expect((await call(`/api/admin/acara/${event.id}/checkin/${created.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`/api/admin/acara/${event.id}/checkin/${list.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    // Duplikat acara copies the lists with a new link.
    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    const [copied] = await lists(copy.id)
    expect(copied).toMatchObject({ name: 'Check-in utama' })
    expect(copied!.code).not.toBe(list.code)
  })
})

describe('the check-in app', () => {
  it('signs in with the access code, limits wrong codes, and signs out everyone when the code is reset', async () => {
    const { event, list } = await setUp()
    const gate = await call(`/api/publik/checkin/${list.code}`)
    expect(gate.status).toBe(401)
    expect(await gate.json()).toMatchObject({ login: true, gate: { list: 'Check-in utama', event: event.title } })
    expect((await call('/api/publik/checkin/NOPE00000000')).status).toBe(404)

    const wrong = list.access_code === '000000' ? '111111' : '000000'
    expect((await login(list.code, wrong)).status).toBe(403)
    const session = await linkSession(list)
    const opened = await session.get<CheckinApp>('')
    expect(opened.status).toBe(200)
    expect(opened.data).toMatchObject({ staff: false, actor: 'Rina (tautan)', list: { name: 'Check-in utama', state: 'active' } })

    for (let i = 0; i < 10; i++) await login(list.code, wrong, '198.51.100.4')
    expect((await login(list.code, list.access_code, '198.51.100.4')).status).toBe(429)

    // Signed-in staff need no code.
    expect((await call(`/api/publik/checkin/${list.code}`, { cookie: admin })).status).toBe(200)

    await call(`/api/admin/acara/${event.id}/checkin/${list.id}/kode`, { method: 'POST', cookie: admin })
    expect((await session.get('')).status).toBe(401)
  })

  it('checks a ticket in once, refuses unknown, unpaid, cancelled, and other-list tickets, and checks out', async () => {
    const { event, umum, vip, list, free } = await setUp()
    const session = await linkSession(list)
    const first = await session.scan(free.attendees[0]!)
    expect(first).toMatchObject({ result: 'in', attendee: { name: 'Tamu Umum 1', ticket: 'Umum' } })
    expect(first.attendee!.order_code).toBe(free.code)
    expect(first.attendee).not.toHaveProperty('notes')
    expect(await session.scan(free.attendees[0]!.toLowerCase())).toMatchObject({ result: 'already' })
    expect(await session.scan('ZZZZZZZZZZ')).toMatchObject({ result: 'refused', attendee: null })

    const unpaid = await buy(event, vip, 1, true)
    expect(await session.scan(unpaid.attendees[0]!)).toMatchObject({ result: 'refused', message: expect.stringMatching(/belum lunas/) })

    const [second] = (await (await call(`/api/acara/${event.id}/peserta?q=${free.attendees[1]}`, { cookie: admin })).json<ListPage<AttendeeSummary>>()).items
    await call(`/api/admin/acara/${event.id}/peserta/${second!.id}/batal`, { method: 'POST', cookie: admin })
    expect(await session.scan(free.attendees[1]!)).toMatchObject({ result: 'refused', message: 'Tiket ini sudah dibatalkan.' })

    const vipOnly = await (await call(`/api/admin/acara/${event.id}/checkin`, { method: 'POST', cookie: admin, body: { name: 'VIP', description: '', ticket_type_ids: [vip.id], date_id: null, opens_at: null, closes_at: null, show_order: false, show_notes: false, show_answers: false } })).json<CheckinList>()
    const vipSession = await linkSession(vipOnly)
    const other = await vipSession.scan(free.attendees[0]!)
    expect(other).toMatchObject({ result: 'refused', message: 'Tiket Umum tidak termasuk daftar ini.' })
    expect(other.attendee).not.toHaveProperty('order_code')

    const id = first.attendee!.id
    expect(await session.set(id, 'out')).toMatchObject({ result: 'out' })
    expect(await session.set(id, 'out')).toMatchObject({ result: 'refused' })
    expect(await session.set(id, 'in')).toMatchObject({ result: 'in' })

    const detail = await (await call(`/api/acara/${event.id}/peserta/${id}`, { cookie: admin })).json<AttendeeDetail>()
    expect(detail.checkins.map((c) => [c.action, c.actor])).toEqual([['in', 'Rina (tautan)'], ['out', 'Rina (tautan)'], ['in', 'Rina (tautan)']])
    expect(detail.checked_in_at).not.toBeNull()
    expect((await (await call(`/api/acara/${event.id}/peserta?checkin=in`, { cookie: admin })).json<ListPage<AttendeeSummary>>()).total).toBe(1)
  })

  it('lets unpaid orders in when the event allows it, and respects the opening window', async () => {
    const { event, vip, list } = await setUp({ unpaid_checkin: true })
    const session = await linkSession(list)
    const unpaid = await buy(event, vip, 1, true)
    expect(await session.scan(unpaid.attendees[0]!)).toMatchObject({ result: 'in', attendee: { status: 'unpaid' } })

    const later = await (await call(`/api/admin/acara/${event.id}/checkin`, { method: 'POST', cookie: admin, body: { name: 'Sesi sore', description: '', ticket_type_ids: null, date_id: null, opens_at: '2030-05-01T15:00', closes_at: null, show_order: true, show_notes: true, show_answers: true } })).json<CheckinList>()
    expect(later.state).toBe('not_open')
    expect(await (await linkSession(later)).scan(unpaid.attendees[0]!)).toMatchObject({ result: 'refused', message: 'Check-in daftar ini belum dibuka.' })
  })

  it('searches attendees and counts check-ins', async () => {
    const { event, umum, list, free } = await setUp()
    await buy(event, umum, 1)
    const session = await linkSession(list)
    await session.scan(free.attendees[0]!)
    const found = await session.get<CheckinAttendee[]>('/cari?q=tamu%20umum')
    expect(found.data.map((a) => a.name)).toEqual(['Tamu Umum 1', 'Tamu Umum 1', 'Tamu Umum 2'])
    expect(found.data.filter((a) => a.checked_in_at !== null)).toHaveLength(1)
    expect((await session.get<CheckinAttendee[]>(`/cari?q=${free.code}`)).data).toHaveLength(2)

    const stats = (await session.get<CheckinStats>('/statistik')).data
    expect(stats).toMatchObject({ total: 3, checked_in: 1, tickets: [{ name: 'Umum', total: 3, checked_in: 1 }] })
    expect(stats.per_minute.reduce((a, b) => a + b, 0)).toBe(1)
    expect(stats.recent[0]).toMatchObject({ name: 'Tamu Umum 1', action: 'in' })
    expect((await lists(event.id))[0]).toMatchObject({ total: 3, checked_in: 1 })
  })
})

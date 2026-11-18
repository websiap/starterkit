import { beforeEach, describe, expect, it } from 'vitest'
import type { CapacityGroupSummary, EventDetail, TicketCategory, TicketType } from './contract'
import type { PublicCategory } from './checkout'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const TICKET = { description: '', kind: 'ticket', price_type: 'free', price: 0, min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 10, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

async function setUp() {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Kelas', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (name: string) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, name, quantity: 10 } })).json<TicketType>()
  const regular = await save('Reguler')
  const student = await save('Pelajar')
  const vip = await save('VIP')
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return { event, regular, student, vip, dateId: event.single_date!.id }
}

const reserve = (slug: string, dateId: number, items: { ticket_type_id: number; quantity: number }[]) => call(`/api/publik/acara/${slug}/pesan`, { method: 'POST', body: { date_id: dateId, items } })
const groups = async (eventId: number) => (await call(`/api/acara/${eventId}/kuota`, { cookie: admin })).json<{ groups: CapacityGroupSummary[] }>()

describe('kuota bersama', () => {
  it('limits tickets together on a date while active, and only tracks when not', async () => {
    const { event, regular, student, vip, dateId } = await setUp()
    const create = await call(`/api/admin/acara/${event.id}/kuota`, { method: 'POST', cookie: admin, body: { name: 'Kursi aula', capacity: 5, active: true, ticket_ids: [regular.id, student.id] } })
    expect(create.status).toBe(201)
    const [group] = (await groups(event.id)).groups
    expect(group).toMatchObject({ name: 'Kursi aula', capacity: 5, used: 0, active: true })

    expect((await reserve(event.slug, dateId, [{ ticket_type_id: regular.id, quantity: 3 }])).status).toBe(201)
    const left = await (await call(`/api/publik/acara/${event.slug}/tiket?tanggal=${dateId}`)).json<PublicCategory[]>()
    const remaining = new Map(left[0]!.tickets.map((t) => [t.id, t.remaining]))
    expect([remaining.get(regular.id), remaining.get(student.id), remaining.get(vip.id)]).toEqual([2, 2, 10])

    const over = await reserve(event.slug, dateId, [{ ticket_type_id: regular.id, quantity: 1 }, { ticket_type_id: student.id, quantity: 2 }])
    expect(over.status).toBe(409)
    expect(await over.json()).toEqual({ error: 'Kuota Kursi aula tinggal 2.' })
    expect((await reserve(event.slug, dateId, [{ ticket_type_id: vip.id, quantity: 4 }])).status).toBe(201)

    // Manual orders respect the group unless overridden.
    const manual = await call(`/api/admin/acara/${event.id}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: dateId, items: [{ ticket_type_id: student.id, quantity: 3 }], name: 'Sari', email: '', phone: '', payment: 'free' } })
    expect(await manual.json()).toMatchObject({ error: 'Pelajar tinggal 2.', full: true })

    expect((await groups(event.id)).groups[0]!.used).toBe(3)
    await call(`/api/admin/acara/${event.id}/kuota/${group!.id}`, { method: 'PUT', cookie: admin, body: { name: 'Kursi aula', capacity: 5, active: false, ticket_ids: [regular.id, student.id] } })
    expect((await reserve(event.slug, dateId, [{ ticket_type_id: student.id, quantity: 5 }])).status).toBe(201)
    expect((await groups(event.id)).groups[0]).toMatchObject({ used: 8, active: false })

    // Duplicating the event copies its groups onto the new tickets.
    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    const copied = (await groups(copy.id)).groups
    expect(copied).toHaveLength(1)
    expect(copied[0]!.ticket_ids).not.toContain(regular.id)
    expect(copied[0]!.ticket_ids).toHaveLength(2)

    expect((await call(`/api/admin/acara/${event.id}/kuota/${group!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await groups(event.id)).groups).toEqual([])
  })

  it('validates groups', async () => {
    const { event, regular } = await setUp()
    const other = await setUp()
    const post = (body: Record<string, unknown>) => call(`/api/admin/acara/${event.id}/kuota`, { method: 'POST', cookie: admin, body })
    expect((await post({ name: '', capacity: 5, ticket_ids: [regular.id] })).status).toBe(400)
    expect((await post({ name: 'A', capacity: -1, ticket_ids: [regular.id] })).status).toBe(400)
    expect((await post({ name: 'A', capacity: 5, ticket_ids: [] })).status).toBe(400)
    expect((await post({ name: 'A', capacity: 5, ticket_ids: [other.regular.id] })).status).toBe(400)
    expect((await call(`/api/admin/acara/999/kuota`, { method: 'POST', cookie: admin, body: { name: 'A', capacity: 5, ticket_ids: [regular.id] } })).status).toBe(404)
  })
})

import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { ListPage } from '@/features/list/contract'
import { readPeople } from './app/orders/people'
import type { AttendeeSummary, BulkPreview, BulkResult, EventDetail, OrderDetail, OrderSummary, PublicOrder, TicketCategory, TicketType } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })
const sql = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => query(state.storage.sql))

const TICKET = { description: '', kind: 'ticket', price_type: 'paid', price: 50_000, min_donation: 0, quantity: null, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [],
  hide_before_sale: false, hide_after_sale: false, hide_when_sold_out: false, hidden: false, show_remaining: false, highlighted: false, release_tiers_in_order: false, requires_promo: false }
const person = (name: string, email = '', phone = '') => ({ name, email, phone })
const PEOPLE = [person('Budi', 'budi@example.com', '080000000101'), person('Sari'), person('Andi', 'andi@example.com')]

async function setUp(ticket: Record<string, unknown> = {}) {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Seminar', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const made = await (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, name: 'Reguler', ...ticket } })).json<TicketType>()
  const body = { date_id: event.single_date!.id, ticket: { ticket_type_id: made.id }, mode: 'group', people: PEOPLE, buyer: person('PT Maju', 'hr@example.com'), payment: 'cash', override: false, notify: false }
  const send = (patch: Record<string, unknown> = {}, path = '', cookie = admin) => call(`/api/admin/acara/${event.id}/pesanan/massal${path}`, { method: 'POST', cookie, body: { ...body, ...patch } })
  const orders = async () => (await call(`/api/acara/${event.id}/pesanan`, { cookie: admin })).json<ListPage<OrderSummary>>()
  const attendees = async () => (await call(`/api/acara/${event.id}/peserta?size=100`, { cookie: admin })).json<ListPage<AttendeeSummary>>()
  return { event, send, orders, attendees }
}

describe('bulk orders', () => {
  it('makes one order for a group, with a named ticket per person', async () => {
    const { event, send, attendees } = await setUp()
    const response = await send()
    expect(response.status).toBe(201)
    const { orders: [order, ...rest] } = await response.json<BulkResult>()
    expect(rest).toEqual([])
    expect(await (await call(`/api/acara/${event.id}/pesanan/${order!.id}`, { cookie: admin })).json<OrderDetail>())
      .toMatchObject({ name: 'PT Maju', total: 150_000, units: 3, status: 'completed', source: 'manual', attendees: [{ name: 'Budi', email: 'budi@example.com', phone: '6280000000101' }, { name: 'Sari', email: '' }, { name: 'Andi' }] })
    expect((await attendees()).total).toBe(3)
    expect((await (await call(`/api/publik/pesanan/${order!.code}?t=${order!.token}`)).json<PublicOrder>()).attendees.map((a) => a.name)).toEqual(['Budi', 'Sari', 'Andi'])
  })

  it('makes one order per person, each opening only their own ticket', async () => {
    const { send, orders } = await setUp()
    const { orders: made } = await (await send({ mode: 'each', buyer: undefined, payment: 'unpaid' })).json<BulkResult>()
    expect(made).toHaveLength(3)
    expect((await orders()).items.map((o) => [o.name, o.total, o.status]).sort()).toEqual([['Andi', 50_000, 'awaiting_transfer'], ['Budi', 50_000, 'awaiting_transfer'], ['Sari', 50_000, 'awaiting_transfer']])
    for (const [i, { code, token }] of made.entries()) expect((await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()).attendees.map((a) => a.name)).toEqual([PEOPLE[i]!.name])
  })

  it('adds no one when the list does not fit, unless told to', async () => {
    for (const mode of ['group', 'each']) {
      const { send, attendees } = await setUp({ quantity: 2 })
      const refused = await send({ mode })
      expect([refused.status, await refused.json()]).toEqual([409, { error: 'Reguler tinggal 2.', full: true }])
      expect((await attendees()).total).toBe(0)
      expect((await send({ mode, override: true })).status).toBe(201)
      expect((await attendees()).total).toBe(3)
    }
  })

  it('previews the total, the quota, and names that already have a ticket, without saving', async () => {
    const { send, orders } = await setUp({ quantity: 2 })
    await send({ people: [person('SARI')] })
    for (const mode of ['group', 'each']) expect(await (await send({ mode }, '/pratinjau')).json<BulkPreview>()).toEqual({ total: 150_000, full: 'Reguler tinggal 1.', registered: [1] })
    expect((await (await send({ payment: 'free' }, '/pratinjau')).json<BulkPreview>()).total).toBe(0)
    expect((await orders()).total).toBe(1)
  })

  it('emails only when asked: the buyer, or everyone with an address', async () => {
    await sql((s) => { for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.example.com', 'mail.fromAddress': 'tiket@example.com', 'mail.password': 'x' })) putSetting(s, key, value, null) })
    const { send } = await setUp()
    const sent = () => sql((s) => s.exec<{ to_address: string }>('SELECT to_address FROM mail_outbox ORDER BY id').toArray().map((m) => m.to_address))
    await send(); await send({ mode: 'each' })
    expect(await sent()).toEqual([])
    await send({ notify: true })
    expect(await sent()).toEqual(['hr@example.com'])
    await send({ mode: 'each', notify: true })
    expect((await sent()).slice(1)).toEqual(['budi@example.com', 'andi@example.com'])
  })

  it('takes 200 people either way, and refuses more, bad rows, products, and Petugas', async () => {
    const { send, attendees } = await setUp()
    const many = Array.from({ length: 200 }, (_, i) => person(`Tamu ${i + 1}`, `tamu${i + 1}@example.com`, '080000000101'))
    expect((await send({ people: many })).status).toBe(201)
    expect((await send({ people: many, mode: 'each' })).status).toBe(201)
    expect((await attendees()).total).toBe(400)
    for (const wrong of [{ people: [...many, person('X')] }, { people: [] }, { people: [person('Budi'), person('Sari', 'salah')] }, { buyer: person('') }, { mode: 'lain' }, { payment: 'toString' }]) expect((await send(wrong)).status).toBe(400)
    expect((await send({}, '', await accountSession(admin))).status).toBe(403)
    expect((await (await setUp({ kind: 'product' })).send()).status).toBe(400)
  })
})

describe('reading a pasted list', () => {
  const read = (text: string) => readPeople(text).map(({ name, email, phone, problem }) => [name, email, phone, problem])

  it('reads one name per line, keeping the first and dropping list numbers', () => {
    expect(read('1. Budi Santoso\n2) Sari, S.Kom\n\n  Andi  ')).toEqual([['Budi Santoso', '', '', null], ['Sari, S.Kom', '', '', null], ['Andi', '', '', null]])
  })
  it('reads spreadsheet columns with or without headings, in any order', () => {
    const row = ['Budi', 'budi@example.com', '6280000000101', null]
    expect(read('No HP\tNama Lengkap\tE-mail\n080000000101\tBudi\tBudi@example.com')).toEqual([row])
    expect(read('1\tBudi\t80000000101\tbudi@example.com')).toEqual([row])
    expect(read('Budi;budi@example.com;080000000101')).toEqual([row])
  })
  it('says what is wrong with a row', () => {
    expect(read('Budi\tsalah@\nSari\tsari@example.com').map((r) => r[3])).toEqual(['Email tidak valid.', null])
    expect(read('Nama\tEmail\n\tx@example.com')[0]![3]).toBe('Isi nama peserta.')
    expect(readPeople(' \n')).toEqual([])
  })
})

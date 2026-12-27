import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { CheckinList, DateChange, EventSummary, PromoCode, PublicEvent, DateImpact, ChangeContact, EventDetail, OrderDetail, OrderSummary, PublicOrder, RefundTarget, ScanResult, TicketCategory, TicketType } from './contract'
import { cancelDates, moveDates } from './date-changes'
import { CHANGE_MAIL_BATCH, queueChangeMails } from './mails'
import type { PendingTransfer } from './payments'
import { toUtc } from './recurrence'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const inMain = <T>(run: (sql: SqlStorage, state: DurableObjectState) => T | Promise<T>) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql, state))
/** Mail on, with a password that cannot be read: mail is queued and waits, and nothing reaches the network. */
const mailOn = () => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.acara.id', 'mail.fromAddress': 'noreply@acara.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
})
type Mail = { to_address: string; subject: string; text_body: string; html_body: string; ref: string }
const outbox = (kind = '') => inMain((sql) => sql.exec<Mail>(`SELECT * FROM mail_outbox WHERE ref LIKE '%' || ? ORDER BY id`, kind).toArray())
const queueMails = () => inMain((sql) => queueChangeMails(sql))
const exec = (query: string, ...params: SqlStorageValue[]) => inMain((sql) => { sql.exec(query, ...params).toArray() })

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const TELL = { notify: true, reason: 'Gedung dipakai acara lain', refund_until: day(7) }
const TARGET: RefundTarget = { bank: 'Bank Contoh', number: '0001234567', holder: 'Budi Santoso' }
const OLD = { starts_at: '2030-05-01T12:00:00.000Z' }
const TICKET = { description: '', kind: 'ticket', min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

/** A live event on 1 May 2030 with a paid ticket (Reguler, 3 units), a free one (Gratis, 5), and transfer manual on. */
async function setUp() {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: `Kelas ${Math.random()}`, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const base = `/api/admin/acara/${event.id}`
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (body: Record<string, unknown>) => (await call(`${base}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, ...body } })).json<TicketType>()
  const paid = await save({ name: 'Reguler', price_type: 'paid', price: 50_000, quantity: 3 })
  const free = await save({ name: 'Gratis', price_type: 'free', price: 0, quantity: 5 })
  await call(base, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, duitku: false, transfer: true } } })
  await call(`${base}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  const dateId = event.single_date!.id
  const act = (id: number, action: string, body: Record<string, unknown> = {}, cookie = admin) => call(`${base}/pesanan/${id}/${action}`, { method: 'POST', cookie, body })
  const reserve = async (ticket: TicketType, quantity = 1) => (await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: dateId, items: [{ ticket_type_id: ticket.id, quantity }] } })).json<{ code: string; token: string }>()
  const fill = (key: { code: string; token: string }, quantity = 1) => call(`/api/publik/pesanan/${key.code}/data?t=${key.token}`, { method: 'PUT', body: { name: 'Budi', email: 'budi@example.com', phone: '080000000101', attendees: Array.from({ length: quantity }, () => ({ name: 'Tamu', email: '', phone: '' })) } })
  const idOf = async (code: string) => (await (await call(`/api/acara/${event.id}/pesanan?q=${code}`, { cookie: admin })).json<{ items: OrderSummary[] }>()).items[0]!.id
  /** `paid` is a transfer the organizer confirmed, unless `confirmed` is off. */
  const buy = async (ticket: TicketType, quantity = 1, confirmed = true) => {
    const key = await reserve(ticket, quantity)
    await fill(key, quantity)
    if (ticket.price_type === 'paid') await call(`/api/publik/pesanan/${key.code}/bayar?t=${key.token}`, { method: 'POST', body: { method: 'transfer' } })
    const id = await idOf(key.code)
    if (ticket.price_type === 'paid' && confirmed) expect((await act(id, 'lunas')).status).toBe(200)
    return { ...key, id }
  }
  return {
    event, paid, free, dateId, act, reserve, fill, buy, idOf,
    move: (starts_at: string, move?: unknown, cookie = admin) => call(base, { method: 'PATCH', cookie, body: { starts_at, ends_at: null, ...(move === undefined ? {} : { move }) } }),
    bulk: (change: Record<string, unknown>, ids = [dateId]) => call(`${base}/jadwal/massal`, { method: 'POST', cookie: admin, body: { ids, change } }),
    impact: async (ids = [dateId]) => (await call(`${base}/jadwal/dampak?ids=${ids.join(',')}`, { cookie: admin })).json<DateImpact>(),
    detail: async (id: number, cookie = admin) => (await call(`/api/acara/${event.id}/pesanan/${id}`, { cookie })).json<OrderDetail>(),
    target: (id: number, cookie = admin) => call(`${base}/pesanan/${id}/tujuan-refund`, { cookie }),
    changes: async () => (await call(`${base}/perubahan`, { cookie: admin })).json<DateChange[]>(),
    contacts: async (id: number) => (await call(`${base}/perubahan/${id}`, { cookie: admin })).json<ChangeContact[]>(),
    remaining: async (ticket: TicketType) => (await (await call(`/api/publik/acara/${event.slug}/tiket?tanggal=${dateId}`)).json<{ tickets: { id: number; remaining: number | null }[] }[]>()).flatMap((c) => c.tickets).find((t) => t.id === ticket.id)?.remaining,
  }
}
type Key = { code: string; token: string }
const view = async ({ code, token }: Key) => (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()
const decline = ({ code, token }: Key, target: unknown = null, ip = '203.0.113.7') => call(`/api/publik/pesanan/${code}/tidak-hadir?t=${token}`, { method: 'POST', body: { target }, ip })
const errorOf = async (response: Response) => (await response.json<{ error: string }>()).error

describe('moving a date with orders', () => {
  it('asks the organizer first, tells the buyers, and keeps the order and its ticket', async () => {
    await mailOn()
    const app = await setUp()
    // Without orders: as simple as before.
    expect((await app.move('2030-05-01T18:00')).status).toBe(200)
    expect((await app.move('2030-05-01T19:00')).status).toBe(200)
    const order = await app.buy(app.paid, 2)
    const before = await view(order)
    expect(before).toMatchObject({ moved: null, decline: null, refund_due: null })
    expect(await app.impact()).toMatchObject({ orders: 1, attendees: 2, paid: 1, refund_total: 100_000, checked_in: 0, unreachable: { moved: 0, cancelled: 0 } })

    const refused = await app.move('2030-05-08T19:00')
    expect(refused.status).toBe(409)
    expect((await view(order)).date.starts_at).toBe(OLD.starts_at)
    expect((await app.move('2030-05-08T19:00', { notify: true, reason: ' ', refund_until: null })).status).toBe(400)
    expect((await app.move('2030-05-08T19:00', { ...TELL, refund_until: '2030-05-09' })).status).toBe(409)
    expect((await app.move('2030-05-08T19:00', { ...TELL, refund_until: day(-2) })).status).toBe(409)
    expect((await view(order)).date.starts_at).toBe(OLD.starts_at)

    expect((await app.move('2030-05-08T19:00', TELL)).status).toBe(200)
    const after = await view(order)
    expect(after).toMatchObject({ status: 'completed', moved: { ...OLD, reason: TELL.reason }, date: { starts_at: '2030-05-08T12:00:00.000Z' }, decline: { state: 'open', refund: 100_000 } })
    expect(after.attendees).toEqual(before.attendees)
    expect(after.decline!.until).toBe(toUtc(TELL.refund_until, '23:59', 'Asia/Jakarta'))

    await queueMails()
    const [mail, ...rest] = await outbox(':rescheduled')
    expect(rest).toEqual([])
    expect(mail).toMatchObject({ to_address: 'budi@example.com', ref: `event:order:${order.id}:rescheduled` })
    for (const text of ['1 Mei 2030', '8 Mei 2030', TELL.reason, 'Tidak bisa hadir', 'Rp']) expect(mail!.text_body).toContain(text)
    expect(mail!.text_body).toContain(`${ORIGIN}/pesanan/${order.code}`)
    await queueMails()
    expect(await outbox(':rescheduled')).toHaveLength(1)
    expect((await app.detail(order.id)).log.find((entry) => entry.action === 'date_moved')?.detail).toContain('8 Mei 2030')
    expect(await (await call(`/pesanan/${order.code}/tiket/semua?t=${order.token}`)).text()).toBeTruthy()
  })

  it('scans an old ticket after the move', async () => {
    const app = await setUp()
    const order = await app.buy(app.free)
    await app.move('2030-05-08T19:00', TELL)
    const [list] = await (await call(`/api/acara/${app.event.id}/checkin`, { cookie: admin })).json<CheckinList[]>()
    const { token } = await (await call(`/api/publik/checkin/${list!.code}/masuk`, { method: 'POST', body: { code: list!.access_code, name: 'Rina' } })).json<{ token: string }>()
    const ticket = (await view(order)).attendees[0]!.code
    const scan = async () => (await call(`/api/publik/checkin/${list!.code}/pindai`, { method: 'POST', body: { code: ticket }, headers: { 'X-Checkin-Token': token } })).json<ScanResult>()
    expect((await scan()).result).toBe('in')
    // Checked in: the buyer can no longer ask, until a check-out.
    expect((await view(order)).decline?.state).toBe('checked_in')
    expect((await decline(order)).status).toBe(409)
  })

  it('moves silently: no email, no notice, no offer, only the timeline', async () => {
    await mailOn()
    const app = await setUp()
    const order = await app.buy(app.free)
    expect((await app.move('2030-05-01T20:00', { notify: false, reason: '', refund_until: day(7) })).status).toBe(200)
    await queueMails()
    expect(await outbox(':rescheduled')).toEqual([])
    expect(await view(order)).toMatchObject({ moved: null, decline: null })
    expect((await decline(order)).status).toBe(409)
    expect((await app.detail(order.id)).log.find((entry) => entry.action === 'date_moved')?.detail).toContain('pembeli tidak diberi tahu')
    expect(await app.changes()).toEqual([])
  })

  it('moved twice: shows the schedule ordered, keeps an earlier offer, and tells once', async () => {
    await mailOn()
    const app = await setUp()
    const first = await app.buy(app.free)
    await app.move('2030-05-08T19:00', TELL)
    const second = await app.buy(app.free)
    expect(await view(second)).toMatchObject({ moved: null, decline: null })
    expect((await decline(second)).status).toBe(409)
    await app.move('2030-05-15T19:00', { notify: true, reason: 'Pindah lagi', refund_until: null })
    expect(await view(first)).toMatchObject({ moved: { ...OLD, reason: 'Pindah lagi' }, decline: { state: 'open' } })
    expect(await view(second)).toMatchObject({ moved: { starts_at: '2030-05-08T12:00:00.000Z' }, decline: null })
    await queueMails()
    expect((await outbox(':rescheduled')).map((mail) => mail.ref)).toEqual([first, second].map((o) => `event:order:${o.id}:rescheduled`))
    // Back to the day of the first order: it shows where it was in between.
    await app.move('2030-05-01T19:00', { notify: true, reason: 'Kembali', refund_until: null })
    expect((await view(first)).moved?.starts_at).toBe('2030-05-15T12:00:00.000Z')
    // A move to before the deadline shortens it to the start.
    const soon = `${day(3)}T19:00`
    await app.move(soon, { notify: true, reason: 'Lebih cepat', refund_until: null })
    expect((await view(first)).decline?.until).toBe(toUtc(day(3), '19:00', 'Asia/Jakarta'))
  })

  it('open checkouts and unpaid transfers follow the date', async () => {
    const app = await setUp()
    const open = await app.reserve(app.free)
    const transfer = await app.buy(app.paid, 1, false)
    await exec('UPDATE event_orders SET reserved_until = ? WHERE id = ?', '2030-04-01T00:00:00.000Z', transfer.id)
    const start = `${day(2)}T19:00`
    await app.move(start, { ...TELL, refund_until: day(1) })
    expect((await view(open)).moved).not.toBeNull()
    expect((await app.fill(open)).status).toBe(200)
    expect(await view(open)).toMatchObject({ status: 'completed', moved: OLD, decline: { state: 'open', refund: 0 } })
    expect(await view(transfer)).toMatchObject({ status: 'awaiting_transfer', reserved_until: toUtc(day(2), '19:00', 'Asia/Jakarta'), decline: { refund: 0 } })
    // Ended before the transfer was confirmed: Tandai lunas makes it a refund.
    await call(`/api/publik/pesanan/${transfer.code}/sudah-bayar?t=${transfer.token}`, { method: 'POST' })
    expect(await (await decline(transfer)).json()).toEqual({ status: 'cancelled' })
    expect(await app.remaining(app.paid)).toBe(3)
    const pending = await (await call(`/api/acara/${app.event.id}/transfer`, { cookie: admin })).json<PendingTransfer[]>()
    expect(pending.map((o) => [o.code, o.status])).toEqual([[transfer.code, 'cancelled']])
    expect((await app.act(transfer.id, 'lunas')).status).toBe(200)
    expect(await view(transfer)).toMatchObject({ status: 'needs_refund', refund_due: { amount: 50_000, target_saved: false } })
    expect(await app.remaining(app.paid)).toBe(3)
  })

  it('says what keeps its own time, and who email cannot reach', async () => {
    const app = await setUp()
    const order = await app.buy(app.free)
    await exec(`UPDATE event_ticket_types SET sale_ends_at = '2030-04-30T00:00:00.000Z' WHERE id = ?`, app.paid.id)
    expect(await app.impact()).toMatchObject({ unreachable: { moved: 1, cancelled: 1 }, fixed: { tickets: [{ name: 'Reguler', from: null, to: '2030-04-30T00:00:00.000Z' }], lists: [], promos: [] } })
    await app.move('2030-05-08T19:00', TELL)
    const [change] = await app.changes()
    expect(change).toMatchObject({ kind: 'moved', contacts: 1, reason: TELL.reason, from: OLD })
    expect(await app.contacts(change!.id)).toMatchObject([{ order_id: order.id, token: order.token, phone: expect.stringContaining('80000000101'), refund: 0, from: OLD }])
    const member = await accountSession(admin)
    expect((await call(`/api/admin/acara/${app.event.id}/perubahan`, { cookie: member })).status).toBe(403)
    expect((await call(`/api/admin/acara/${app.event.id}/perubahan/999`, { cookie: admin })).status).toBe(404)
  })
})

describe('"Tidak bisa hadir"', () => {
  it('asks where the money goes, frees the seats once, and keeps the destination private', async () => {
    await mailOn()
    const app = await setUp()
    const order = await app.buy(app.paid, 3)
    await app.move('2030-05-08T19:00', TELL)
    expect(await app.remaining(app.paid)).toBe(0)
    expect(await errorOf(await decline(order))).toContain('Isi rekening')
    expect((await decline(order, { ...TARGET, number: 'abc' })).status).toBe(400)
    const answers = await Promise.all([decline(order, TARGET), decline(order, TARGET)])
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await app.remaining(app.paid)).toBe(3)
    const page = await view(order)
    expect(page).toMatchObject({ status: 'needs_refund', closed_by: 'buyer', decline: null, refund_due: { amount: 150_000, target_saved: true } })

    // Only Pengelola reads the destination, and only at its own address.
    const member = await accountSession(admin)
    expect(await (await app.target(order.id)).json()).toEqual({ target: TARGET })
    expect((await app.target(order.id, member)).status).toBe(403)
    const elsewhere = [page, await app.detail(order.id), await app.detail(order.id, member), await outbox(), await (await call(`/api/acara/${app.event.id}/pesanan/ekspor`, { cookie: admin })).text(), await (await call(`/api/acara/${app.event.id}/peserta/ekspor`, { cookie: admin })).text()]
    for (const text of elsewhere.map((x) => JSON.stringify(x))) { expect(text).not.toContain(TARGET.number); expect(text).not.toContain(TARGET.holder) }
    expect((await outbox(':refund_requested'))[0]!.text_body).toContain('150.000')

    // It cannot be redirected, and goes away with the refund.
    const change = await call(`/api/publik/pesanan/${order.code}/tujuan-refund?t=${order.token}`, { method: 'PUT', body: { ...TARGET, number: '999999' } })
    expect(change.status).toBe(409)
    expect((await app.act(order.id, 'refund', { amount: 50_000, note: '' })).status).toBe(200)
    expect(await view(order)).toMatchObject({ refund_due: { amount: 100_000, target_saved: true } })
    expect((await app.act(order.id, 'refund', { amount: 100_000, note: '' })).status).toBe(200)
    expect(await (await app.target(order.id)).json()).toEqual({ target: null })
    expect(await view(order)).toMatchObject({ status: 'cancelled', refund_due: null, refunded: 150_000 })
  })

  it('cancels a free or fully refunded order at once, and returns only what is left of a partly refunded one', async () => {
    const app = await setUp()
    const free = await app.buy(app.free)
    const part = await app.buy(app.paid, 2)
    await app.act(part.id, 'refund', { amount: 30_000, note: '' })
    await app.move('2030-05-08T19:00', TELL)
    expect(await (await decline(free)).json()).toEqual({ status: 'cancelled' })
    expect(await app.remaining(app.free)).toBe(5)
    expect((await view(part)).decline?.refund).toBe(70_000)
    expect(await (await decline(part, TARGET)).json()).toEqual({ status: 'needs_refund' })
    expect((await view(part)).refund_due?.amount).toBe(70_000)
  })

  it('answers like a missing order without the token, ends at the deadline, and limits tries', async () => {
    const app = await setUp()
    const order = await app.buy(app.free)
    await app.move('2030-05-08T19:00', TELL)
    const missing = await decline({ code: 'AC-TIDAKADA', token: 'x' })
    const wrong = await decline({ ...order, token: 'salah' })
    const wrongForm = await decline({ ...order, token: 'salah' }, { bank: '' })
    expect([missing.status, wrong.status, wrongForm.status]).toEqual([404, 404, 404])
    expect(await wrong.json()).toEqual(await missing.json())
    expect((await call(`/api/publik/pesanan/${order.code}/tujuan-refund?t=salah`, { method: 'PUT', body: TARGET })).status).toBe(404)
    await exec('UPDATE event_date_changes SET refund_until = ?', new Date(Date.now() - 1000).toISOString())
    expect((await view(order)).decline?.state).toBe('passed')
    expect(await errorOf(await decline(order))).toContain('sudah lewat')
    for (let i = 0; i < 15; i++) await decline({ ...order, token: 'salah' }, null, '203.0.113.99')
    expect((await decline(order, null, '203.0.113.99')).status).toBe(429)
  })
})

describe('cancelling a date with orders', () => {
  it('settles its orders after a confirmation, tells the buyers, and does not revive them', async () => {
    await mailOn()
    const app = await setUp()
    const paid = await app.buy(app.paid, 2)
    const unpaid = await app.buy(app.paid, 1, false)
    const free = await app.buy(app.free)
    const open = await app.reserve(app.free)
    const refused = await app.bulk({ action: 'cancel' })
    expect(refused.status).toBe(409)
    expect(await errorOf(await app.bulk({ action: 'cancel', confirmed: true, reason: '  ' }))).toContain('alasan')
    expect((await view(free)).status).toBe('completed')
    expect(await (await app.bulk({ action: 'cancel', confirmed: true, reason: 'Pembicara sakit' })).json()).toEqual({ updated: 1 })
    expect(await view(paid)).toMatchObject({ status: 'needs_refund', closed_by: 'date', closed_reason: 'Pembicara sakit', refund_due: { amount: 100_000, target_saved: false } })
    for (const order of [unpaid, free, open]) expect(await view(order)).toMatchObject({ status: 'cancelled', closed_by: 'date', refund_due: null })
    await queueMails()
    const mails = await outbox(':date_cancelled')
    expect(mails.map((mail) => mail.ref)).toEqual([paid, unpaid, free].map((o) => `event:order:${o.id}:date_cancelled`))
    expect(mails[0]!.text_body).toContain('100.000')
    expect(mails[2]!.text_body).not.toContain('dikembalikan')
    for (const mail of mails) expect(mail.text_body).toContain('Pembicara sakit')
    expect((await app.detail(paid.id)).log.map((entry) => entry.action)).toContain('date_cancelled')
    // The buyer says where to; then the date opens again without the old orders.
    expect((await call(`/api/publik/pesanan/${paid.code}/tujuan-refund?t=${paid.token}`, { method: 'PUT', body: TARGET })).status).toBe(200)
    expect(await (await app.target(paid.id)).json()).toEqual({ target: TARGET })
    expect((await app.bulk({ action: 'reopen' })).status).toBe(200)
    expect((await view(paid)).status).toBe('needs_refund')
    expect(await app.remaining(app.paid)).toBe(3)
  })

  it('an expired order of a cancelled date cannot be marked paid', async () => {
    const app = await setUp()
    const order = await app.buy(app.paid, 1, false)
    await exec(`UPDATE event_orders SET status = 'expired' WHERE id = ?`, order.id)
    // Nobody to tell: no reason needed.
    expect((await app.bulk({ action: 'cancel', confirmed: true })).status).toBe(200)
    expect((await app.act(order.id, 'lunas')).status).toBe(409)
    expect((await view(order)).status).toBe('expired')
  })
})

describe('cancelling a one-off event', () => {
  const CANCEL = { action: 'cancel', confirmed: true, reason: 'Pembicara sakit' }
  const summary = async (tab: string) => (await call(`/api/acara?tab=${tab}`, { cookie: admin })).json<EventSummary[]>()
  /** Signs in to the event's check-in list and scans there. */
  const door = async (eventId: number) => {
    const [list] = await (await call(`/api/acara/${eventId}/checkin`, { cookie: admin })).json<CheckinList[]>()
    const { token } = await (await call(`/api/publik/checkin/${list!.code}/masuk`, { method: 'POST', body: { code: list!.access_code, name: 'Rina' } })).json<{ token: string }>()
    return async (order: Key) => (await call(`/api/publik/checkin/${list!.code}/pindai`, { method: 'POST', body: { code: (await view(order)).attendees[0]!.code }, headers: { 'X-Checkin-Token': token } })).json<ScanResult>()
  }

  it('stops selling and check-in, says so in public without the reason, and can be opened again', async () => {
    const app = await setUp()
    const [came, late] = [await app.buy(app.free), await app.buy(app.paid)]
    const scan = await door(app.event.id)
    expect((await scan(came)).result).toBe('in')
    expect(await app.impact()).toMatchObject({ orders: 2, checked_in: 1, paid: 1 })
    const member = await accountSession(admin)
    expect((await call(`/api/admin/acara/${app.event.id}/jadwal/massal`, { method: 'POST', cookie: member, body: { ids: [app.dateId], change: CANCEL } })).status).toBe(403)
    expect((await app.bulk(CANCEL)).status).toBe(200)

    expect(await view(came)).toMatchObject({ status: 'cancelled', closed_by: 'date' })
    for (const order of [came, late]) expect((await scan(order)).result).toBe('refused')
    const order = await call(`/api/publik/acara/${app.event.slug}/pesan`, { method: 'POST', body: { date_id: app.dateId, items: [{ ticket_type_id: app.free.id, quantity: 1 }] } })
    expect(order.status).toBe(409)
    const manual = await call(`/api/admin/acara/${app.event.id}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: app.dateId, items: [{ ticket_type_id: app.free.id, quantity: 1 }], name: 'Sari', email: '', phone: '', payment: 'free', override: true } })
    expect(await errorOf(manual)).toBe('Jadwal ini dibatalkan.')

    expect(await (await call(`/api/publik/acara/${app.event.slug}`)).json<PublicEvent>()).toMatchObject({ dates: [], cancelled: OLD })
    const page = await (await call(`/acara/${app.event.slug}`)).text()
    expect(page).toContain('Acara ini dibatalkan')
    expect(page).toContain('1 Mei 2030')
    expect(page).not.toContain('Pembicara sakit')
    expect(await (await call('/')).text()).not.toContain(app.event.title)
    expect((await summary('mendatang')).find((e) => e.id === app.event.id)).toMatchObject({ cancelled: true, next_starts_at: OLD.starts_at })

    // Another date alone does not open it, and the ended orders keep the date they were cancelled on.
    expect((await app.move('2030-06-01T19:00')).status).toBe(200)
    expect((await (await call(`/api/publik/acara/${app.event.slug}`)).json<PublicEvent>()).cancelled).not.toBeNull()
    expect((await app.bulk({ action: 'reopen' })).status).toBe(200)
    expect(await (await call(`/api/publik/acara/${app.event.slug}`)).json<PublicEvent>()).toMatchObject({ cancelled: null, dates: [{ starts_at: '2030-06-01T12:00:00.000Z' }] })
    expect(await view(late)).toMatchObject({ status: 'needs_refund', date: OLD })
    expect((await app.detail(late.id)).date.starts_at).toBe(OLD.starts_at)
    expect((await scan(late)).result).toBe('refused')
  })

  it('releases seats and codes, keeps a reported transfer in sight, and leaves "Tidak bisa hadir" alone', async () => {
    await mailOn()
    const app = await setUp()
    expect((await call(`/api/admin/acara/${app.event.id}/promo`, { method: 'POST', cookie: admin, body: { code: 'HEMAT', discount_type: 'percent', amount: 10, ticket_type_ids: null, max_uses: 1, expires_at: null } })).status).toBe(201)
    const uses = async () => (await (await call(`/api/acara/${app.event.id}/promo`, { cookie: admin })).json<PromoCode[]>())[0]!.uses
    const declined = await app.buy(app.paid)
    await app.move('2030-05-08T19:00', TELL)
    expect((await decline(declined, TARGET)).status).toBe(200)
    const reported = await (await call(`/api/publik/acara/${app.event.slug}/pesan`, { method: 'POST', body: { date_id: app.dateId, items: [{ ticket_type_id: app.paid.id, quantity: 2 }], promo_code: 'HEMAT' } })).json<Key>()
    await app.fill(reported, 2)
    await call(`/api/publik/pesanan/${reported.code}/bayar?t=${reported.token}`, { method: 'POST', body: { method: 'transfer' } })
    await call(`/api/publik/pesanan/${reported.code}/sudah-bayar?t=${reported.token}`, { method: 'POST' })
    expect([await uses(), await app.remaining(app.paid)]).toEqual([1, 1])
    expect(await app.impact()).toMatchObject({ orders: 1, reported: 1, paid: 0 })
    expect((await app.bulk({ ...CANCEL })).status).toBe(200)

    expect(await view(declined)).toMatchObject({ status: 'needs_refund', closed_by: 'buyer', refund_due: { amount: 50_000, target_saved: true } })
    expect(await (await app.target(declined.id)).json()).toEqual({ target: TARGET })
    await queueMails()
    const id = await app.idOf(reported.code)
    expect((await outbox(':date_cancelled')).map((mail) => mail.ref)).toEqual([`event:order:${id}:date_cancelled`])
    expect(await uses()).toBe(0)

    const waiting = await (await call(`/api/acara/${app.event.id}/transfer`, { cookie: admin })).json<PendingTransfer[]>()
    expect(waiting.map((order) => order.code)).toEqual([reported.code])
    expect((await app.act(id, 'lunas')).status).toBe(200)
    expect(await view(reported)).toMatchObject({ status: 'needs_refund', closed_by: 'date', refund_due: { amount: 90_000 } })
    await app.bulk({ action: 'reopen' })
    expect(await app.remaining(app.paid)).toBe(3)
  })

  it('settles an event whose date has passed', async () => {
    const app = await setUp()
    const [paid, free] = [await app.buy(app.paid), await app.buy(app.free)]
    await exec(`UPDATE event_dates SET starts_at = '2020-05-01T12:00:00.000Z', ends_at = '2020-05-01T14:00:00.000Z'`)
    expect(await app.impact()).toMatchObject({ orders: 2, paid: 1 })
    expect((await app.bulk(CANCEL)).status).toBe(200)
    expect((await view(paid)).status).toBe('needs_refund')
    expect((await view(free)).status).toBe('cancelled')
    expect((await summary('berakhir')).find((e) => e.id === app.event.id)).toMatchObject({ cancelled: true })
  })
})

describe('"Sudah dihubungi"', () => {
  it('is set and taken back by hand, counts who is left, and starts again with the next change', async () => {
    const app = await setUp()
    const [first, second] = [await app.buy(app.free), await app.buy(app.free)]
    await app.move('2030-05-08T19:00', TELL)
    const change = (await app.changes())[0]!
    expect(change).toMatchObject({ contacts: 2, waiting: 2 })
    const mark = (orderId: number, contacted: unknown, changeId = change.id, cookie = admin) => call(`/api/admin/acara/${app.event.id}/perubahan/${changeId}/pesanan/${orderId}`, { method: 'PUT', cookie, body: { contacted } })
    expect((await mark(first.id, true)).status).toBe(200)
    expect((await app.changes())[0]).toMatchObject({ contacts: 2, waiting: 1 })
    const marked = (await app.contacts(change.id)).find((c) => c.order_id === first.id)!.contacted
    expect(marked).toMatchObject({ by: 'owner' })
    // Again: the first mark stays.
    expect((await mark(first.id, true)).status).toBe(200)
    expect((await app.contacts(change.id)).map((c) => [c.order_id, c.contacted])).toEqual(expect.arrayContaining([[first.id, marked], [second.id, null]]))
    expect((await mark(second.id, true)).status).toBe(200)
    expect((await app.changes())[0]).toMatchObject({ contacts: 2, waiting: 0 })
    expect((await mark(first.id, false)).status).toBe(200)
    expect((await app.changes())[0]).toMatchObject({ waiting: 1 })

    expect((await mark(first.id, 'ya')).status).toBe(400)
    expect((await mark(999, true)).status).toBe(404)
    expect((await mark(first.id, true, 999)).status).toBe(404)
    expect((await mark(first.id, true, change.id, await accountSession(admin))).status).toBe(403)
    const other = await setUp()
    expect((await call(`/api/admin/acara/${other.event.id}/perubahan/${change.id}/pesanan/${first.id}`, { method: 'PUT', cookie: admin, body: { contacted: true } })).status).toBe(404)

    await app.move('2030-05-15T19:00', TELL)
    const [next, ...older] = await app.changes()
    expect(older).toEqual([])
    expect(next!.id).not.toBe(change.id)
    expect(next).toMatchObject({ contacts: 2, waiting: 2 })
    await app.bulk({ action: 'cancel', confirmed: true, reason: 'Batal' })
    expect((await app.changes()).find((c) => c.kind === 'cancelled')).toMatchObject({ contacts: 2, waiting: 2 })
  })
})

describe('the schedule of a recurring event', () => {
  it('handles a hundred and more dates at once, and does not generate a moved date again', async () => {
    const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Kelas rutin', kind: 'recurring', timezone: 'Asia/Jakarta' } })).json<EventDetail>()
    const url = `/api/admin/acara/${event.id}/jadwal`
    const rule = { frequency: 'daily', interval: 1, times: [{ time: '19:00', duration_minutes: 60 }], start: '2030-01-01', count: 120, excluded_dates: [], default_capacity: null }
    const save = () => call(`${url}/aturan`, { method: 'PUT', cookie: admin, body: rule })
    expect((await save()).status).toBe(200)
    const rows = () => inMain((sql) => sql.exec<{ id: number; starts_at: string }>('SELECT id, starts_at FROM event_dates WHERE event_id = ? ORDER BY starts_at', event.id).toArray())
    const all = await rows()
    expect(all).toHaveLength(120)
    const moved = await call(`${url}/massal`, { method: 'POST', cookie: admin, body: { ids: all.map((d) => d.id), change: { action: 'shift', minutes: 60 } } })
    expect(await moved.json()).toEqual({ updated: 120 })
    expect((await save()).status).toBe(200)
    expect((await rows()).map((d) => d.id)).toEqual(all.map((d) => d.id))
  })
})

describe('many orders', () => {
  it('moves and cancels a date with 1,000 orders in few writes, and queues the emails in steps', async () => {
    await mailOn()
    const app = await setUp()
    const order = await app.buy(app.free)
    const written = await inMain((sql) => {
      const columns = sql.exec<{ name: string }>(`SELECT name FROM pragma_table_info('event_orders') WHERE name NOT IN ('id', 'code', 'email')`).toArray().map((c) => c.name).join(', ')
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 999)
        INSERT INTO event_orders (code, email, ${columns}) SELECT 'AC-N' || i, 'n' || i || '@example.com', ${columns} FROM n, event_orders WHERE id = ?`, order.id)
      let rows = 0
      const counted = new Proxy(sql, { get: (target, key) => key !== 'exec' ? Reflect.get(target, key) : (query: string, ...params: SqlStorageValue[]) => {
        const all = target.exec(query, ...params)
        const list = all.toArray()
        rows += all.rowsWritten
        return { toArray: () => list, one: () => list[0], [Symbol.iterator]: () => list[Symbol.iterator]() }
      } }) as SqlStorage
      const date = sql.exec<{ id: number; starts_at: string; ends_at: string }>('SELECT id, starts_at, ends_at FROM event_dates WHERE id = ?', app.dateId).one()
      const error = moveDates(counted, { id: app.event.id, kind: 'single', timezone: 'Asia/Jakarta' }, [{ ...date, new_starts_at: '2030-05-08T12:00:00.000Z', new_ends_at: '2030-05-08T14:00:00.000Z' }], TELL, { actor: 'admin', origin: ORIGIN })
      const move = rows
      rows = 0
      queueChangeMails(counted)
      const step = rows
      const queued = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM mail_outbox WHERE ref LIKE '%:rescheduled'`).one().n
      for (let i = 0; i < 25; i++) queueChangeMails(sql)
      const total = sql.exec<{ n: number }>(`SELECT count(DISTINCT ref) AS n FROM mail_outbox WHERE ref LIKE '%:rescheduled'`).one().n
      rows = 0
      const cancelledDates = cancelDates(counted, app.event.id, [app.dateId], { confirmed: true, reason: 'Pembicara sakit' }, { actor: 'admin', origin: ORIGIN })
      return { error, move, step, queued, total, cancelledDates, cancel: rows }
    })
    expect(written).toMatchObject({ error: null, queued: CHANGE_MAIL_BATCH, total: 1000, cancelledDates: 1 })
    // Free Plan: 100,000 rows written a day.
    expect(written.cancel).toBeLessThan(6000)
    expect(written.move).toBeLessThan(20)
    expect(written.step).toBeLessThan(CHANGE_MAIL_BATCH * 6)
    expect(await inMain((sql) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM event_orders WHERE status = 'cancelled'`).one().n)).toBe(1000)
  })

  it('the alarm queues one step at a time and wakes again for the rest', async () => {
    await mailOn()
    const app = await setUp()
    const order = await app.buy(app.free)
    await inMain((sql) => {
      const columns = sql.exec<{ name: string }>(`SELECT name FROM pragma_table_info('event_orders') WHERE name NOT IN ('id', 'code')`).toArray().map((c) => c.name).join(', ')
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 69) INSERT INTO event_orders (code, ${columns}) SELECT 'AC-N' || i, ${columns} FROM n, event_orders WHERE id = ?`, order.id)
    })
    await app.move('2030-05-08T19:00', TELL)
    const soon = async () => { const alarm = await inMain((_, state) => state.storage.getAlarm()); expect(alarm).not.toBeNull(); expect(alarm! - Date.now()).toBeLessThan(5000) }
    const runAlarm = () => runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (instance, state) => { await state.storage.deleteAlarm(); await (instance as unknown as { alarm(): Promise<void> }).alarm() })
    await soon()
    expect(await outbox(':rescheduled')).toHaveLength(0)
    await runAlarm()
    expect(await outbox(':rescheduled')).toHaveLength(CHANGE_MAIL_BATCH)
    await soon()
    await runAlarm()
    expect(await outbox(':rescheduled')).toHaveLength(70)
  })
})

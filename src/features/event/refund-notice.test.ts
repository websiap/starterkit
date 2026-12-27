import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { deliverDue } from '@/features/mail/server'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import type { EventDetail, OrderSummary, TicketCategory, TicketType, WaitingRefunds } from './contract'
import { NOTICE_EVERY_MS, NOTICE_ORDERS, noticeAddresses, queueRefundNotice } from './refund-notice'
import { waitingRefunds } from './refunds'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
let adminId = 0
beforeEach(async () => { const { cookie, user } = await bootstrapAdmin(); admin = cookie; adminId = user.id })

const inMain = <T>(run: (sql: SqlStorage, state: DurableObjectState) => T | Promise<T>) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql, state))
const exec = (query: string, ...params: SqlStorageValue[]) => inMain((sql) => { sql.exec(query, ...params).toArray() })
const CONTACT = 'panitia@acara.id'
/** Mail on, with a password that cannot be read: mail is queued and waits, and nothing reaches the network. */
const mailOn = (contact = CONTACT) => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.acara.id', 'mail.fromAddress': 'noreply@acara.id', 'mail.password': 'x', 'event.organizerContact': contact })) putSetting(sql, key, value, null)
})
type Mail = { id: number; to_address: string; subject: string; text_body: string; html_body: string; ref: string; status: string; next_attempt_at: number }
const outbox = (like: string) => inMain((sql) => sql.exec<Mail>('SELECT * FROM mail_outbox WHERE ref LIKE ? ORDER BY id', like).toArray())
const notices = () => outbox('event:refund-notice:%')
const TARGET = { bank: 'Bank Rahasia', number: '9988776655', holder: 'Pemilik Rekening' }

/** An event whose date moved after `orders` were made by hand (paid in cash; free ones cost nothing), with a refund on offer. */
async function movedEvent(title: string, orders: { name?: string; free?: boolean }[]) {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const base = `/api/admin/acara/${event.id}`
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const ticket = await (await call(`${base}/tiket`, { method: 'POST', cookie: admin, body: { category_id: category!.id, name: 'Reguler', description: '', kind: 'ticket', price_type: 'paid', price: 50_000, min_donation: 0, quantity: null,
    quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] } })).json<TicketType>()
  await call(`${base}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  const made: { id: number; code: string; token: string }[] = []
  for (const { name = 'Budi', free } of orders) {
    const response = await call(`${base}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: event.single_date!.id, items: [{ ticket_type_id: ticket.id, quantity: 1 }], name, email: 'budi@example.com', phone: '', payment: free ? 'free' : 'cash', override: false } })
    expect(response.status).toBe(201)
    const { id } = await response.json<{ id: number }>()
    made.push(await inMain((sql) => sql.exec<{ id: number; code: string; token: string }>('SELECT id, code, token FROM event_orders WHERE id = ?', id).one()))
  }
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  expect((await call(base, { method: 'PATCH', cookie: admin, body: { starts_at: '2030-05-08T19:00', ends_at: null, move: { notify: true, reason: 'Gedung dipakai', refund_until: until } } })).status).toBe(200)
  return { event, base, orders: made }
}
let caller = 0
const decline = (order: { code: string; token: string }, target: unknown = TARGET) => call(`/api/publik/pesanan/${order.code}/tidak-hadir?t=${order.token}`, { method: 'POST', body: { target }, ip: `198.51.100.${caller++ % 250}` })
const waiting = async (cookie = admin) => (await call('/api/admin/refund', { cookie })).json<WaitingRefunds[]>()
const KEY = 'ab'.repeat(32)
/** Delivers what is due over a fake SMTP server; `down`: it cannot be reached. Returns the recipients. */
const deliver = (down = false) => inMain(async (sql, { storage }) => {
  putSetting(sql, 'mail.password', await encryptSecret(KEY, 'mail.password', 'rahasia'), null)
  const sent: string[] = []
  const report = await deliverDue({ storage, env: { SETTINGS_KEY: KEY }, write: (step) => Promise.resolve(step()) }, async () => {
    if (down) throw new Error('connection refused')
    return { send: async ({ to }) => { sent.push(to); return '250 queued' }, close: async () => {} }
  })
  return { report, sent }
})

describe('orders that wait for a refund', () => {
  it('counts them per event with the money still to return, and follows every change', async () => {
    expect(await waiting()).toEqual([])
    const one = await movedEvent('Bazar', [{}, {}, { free: true }])
    const two = await movedEvent('Arisan', [{}])
    expect(await waiting()).toEqual([])
    for (const order of [...one.orders.slice(0, 2), ...two.orders]) expect((await decline(order)).status).toBe(200)
    expect((await decline(one.orders[2]!, null)).status).toBe(200)
    expect(await waiting()).toEqual([
      { event_id: two.event.id, title: 'Arisan', orders: 1, total: 50_000 },
      { event_id: one.event.id, title: 'Bazar', orders: 2, total: 100_000 },
    ])
    // The number is the length of the list it links to.
    expect((await (await call(`/api/acara/${one.event.id}/pesanan?status=needs_refund`, { cookie: admin })).json<{ items: OrderSummary[] }>()).items).toHaveLength(2)

    const refund = (id: number, amount: number) => call(`${one.base}/pesanan/${id}/refund`, { method: 'POST', cookie: admin, body: { amount } })
    expect((await refund(one.orders[0]!.id, 20_000)).status).toBe(200)
    expect((await waiting())[1]).toMatchObject({ orders: 2, total: 80_000 })
    expect((await refund(one.orders[0]!.id, 30_000)).status).toBe(200)
    expect((await waiting())[1]).toMatchObject({ orders: 1, total: 50_000 })
    // Archived: the money is still owed.
    await call(`${two.base}/status`, { method: 'POST', cookie: admin, body: { status: 'archived' } })
    expect((await waiting())[0]).toMatchObject({ title: 'Arisan', orders: 1 })
  })

  it('is for Pengelola only', async () => {
    const member = await accountSession(admin, 'petugas', 'member')
    expect((await call('/api/admin/refund', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/refund')).status).toBe(401)
  })

  it('reads only the waiting orders, and nothing until the next write', async () => {
    const { event, orders } = await movedEvent('Bazar', [{}, {}])
    for (const order of orders) await decline(order)
    await exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
      INSERT INTO event_orders (code, token, event_id, date_id, status, total, paid_at) SELECT 'X' || i, 't', ?, ?, 'completed', 1000, '2026-01-01T00:00:00.000Z' FROM n`, event.id, event.single_date!.id)
    const rows = await inMain((sql) => {
      let read = 0
      const counted = { exec: (query: string, ...params: SqlStorageValue[]) => { const cursor = sql.exec(query, ...params); const all = cursor.toArray(); read += cursor.rowsRead; return { toArray: () => all } } } as unknown as SqlStorage
      expect(waitingRefunds(counted)).toMatchObject([{ orders: 2, total: 100_000 }])
      const first = read
      waitingRefunds(counted)
      return { first, second: read - first }
    })
    expect(rows.first).toBeLessThan(20)
    expect(rows.second).toBe(0)
  })
})

describe('the email to the organizer', () => {
  it('goes out once per request, names the order, and never the bank account', async () => {
    await mailOn(`WA 0812-0000 atau ${CONTACT}.`)
    const { event, orders: [order] } = await movedEvent('Konser <Senja>', [{ name: 'Sari' }])
    expect((await decline(order!)).status).toBe(200)
    expect((await decline(order!)).status).toBe(409)
    const [mail, ...rest] = await notices()
    expect(rest).toEqual([])
    expect(mail).toMatchObject({ to_address: CONTACT, subject: `Permintaan refund ${order!.code}: Konser <Senja>` })
    for (const text of ['Konser <Senja>', order!.code, 'Sari', 'Rp50.000', `${ORIGIN}/app/acara/${event.id}/pesanan?buka=${order!.id}`]) expect(mail!.text_body).toContain(text)
    expect(mail!.html_body).not.toContain('<Senja>')
    for (const secret of [...Object.values(TARGET), order!.token]) expect(JSON.stringify(mail)).not.toContain(secret)
    // The buyer's own email stays.
    expect(await outbox('%:refund_requested')).toHaveLength(1)
  })

  it('is not sent for an order without money to return, or while email is off', async () => {
    const { orders: [paid, free] } = await movedEvent('Bazar', [{}, { free: true }])
    expect((await decline(paid!)).status).toBe(200)
    expect(await notices()).toEqual([])
    expect(await waiting()).toMatchObject([{ orders: 1 }])
    await mailOn()
    expect((await decline(free!, null)).status).toBe(200)
    expect(await notices()).toEqual([])
  })

  it('goes to the contact address, else to admins whose address Google verified, else to nobody', async () => {
    const recipients = () => inMain(noticeAddresses)
    await mailOn('0812-0000 @panitia')
    expect(await recipients()).toEqual([])
    // An address on an account that never signed in with Google proves nothing.
    await exec(`UPDATE users SET profile_email = 'Bos@Gmail.com' WHERE id = ?`, adminId)
    expect(await recipients()).toEqual([])
    const { orders: [order] } = await movedEvent('Bazar', [{}])
    expect((await decline(order!)).status).toBe(200)
    expect(await notices()).toEqual([])
    await exec(`INSERT INTO auth_google_identities (sub, user_id) VALUES ('g1', ?)`, adminId)
    expect(await recipients()).toEqual(['bos@gmail.com'])
    await exec(`UPDATE users SET role = 'member' WHERE id = ?`, adminId)
    expect(await recipients()).toEqual([])
    await mailOn('Hubungi: halo@acara.id/0812')
    expect(await recipients()).toEqual(['halo@acara.id'])
  })

  it('never undoes or fails the request: the mail cannot be made, or the server refuses it', async () => {
    await mailOn()
    const { orders: [first, second] } = await movedEvent('Bazar', [{}, {}])
    await exec(`CREATE TRIGGER broken BEFORE INSERT ON mail_outbox WHEN NEW.ref LIKE 'event:refund-notice:%' BEGIN SELECT RAISE(ABORT, 'broken'); END`)
    expect(await (await decline(first!)).json()).toEqual({ status: 'needs_refund' })
    expect(await notices()).toEqual([])
    expect(await outbox('%:refund_requested')).toHaveLength(1)
    await exec('DROP TRIGGER broken')
    expect((await decline(second!)).status).toBe(200)
    expect((await deliver(true)).report).toMatchObject({ sent: 0, failed: 0 })
    expect(await notices()).toMatchObject([{ status: 'pending' }])
    // The server is back: one email for the organizer, and none again.
    await exec('UPDATE mail_outbox SET next_attempt_at = 0')
    expect((await deliver()).sent.filter((to) => to === CONTACT)).toHaveLength(1)
    expect((await deliver()).sent).toEqual([])
    expect(await waiting()).toMatchObject([{ orders: 2, total: 100_000 }])
  })

  it('a burst makes one email now and one an hour later, whatever the number of requests', async () => {
    await mailOn()
    const amount = NOTICE_ORDERS + 5
    const { orders } = await movedEvent('Bazar', Array.from({ length: amount }, (_, n) => ({ name: n === 1 ? 'Menang di evil.example/x' : `Pembeli ${n}` })))
    expect((await decline(orders[0]!)).status).toBe(200)
    const sentAt = Date.now()
    await exec(`UPDATE mail_outbox SET status = 'sent', sent_at = ? WHERE ref LIKE 'event:refund-notice:%'`, sentAt)
    for (const order of orders.slice(1, 4)) expect((await decline(order)).status).toBe(200)
    let [, digest, ...rest] = await notices()
    expect(rest).toEqual([])
    expect(digest).toMatchObject({ status: 'pending', next_attempt_at: sentAt + NOTICE_EVERY_MS, subject: '3 permintaan refund baru' })
    for (const order of orders.slice(1, 4)) expect(digest!.text_body).toContain(`?buka=${order.id}`)
    expect(digest!.text_body).not.toContain(orders[0]!.code)
    expect(digest!.text_body).toContain('Pemesan · Rp50.000')
    expect(digest!.text_body + digest!.html_body).not.toContain('evil.example')
    expect(digest!.text_body).not.toContain(TARGET.number)

    for (const order of orders.slice(4)) expect((await decline(order)).status).toBe(200)
    ;[, digest, ...rest] = await notices()
    expect(rest).toEqual([])
    // It keeps its time, and stays short.
    expect(digest).toMatchObject({ next_attempt_at: sentAt + NOTICE_EVERY_MS, subject: `${amount - 1} permintaan refund baru` })
    expect(digest!.text_body.match(/\?buka=/g)).toHaveLength(NOTICE_ORDERS)
    expect(digest!.text_body).toContain('Dan 4 permintaan lain.')
    expect(await waiting()).toMatchObject([{ orders: amount }])
  })

  it('after a quiet hour the next request is mailed at once', async () => {
    await mailOn()
    const { orders: [first, second] } = await movedEvent('Bazar', [{}, {}])
    await decline(first!)
    const now = Date.now()
    await exec(`UPDATE mail_outbox SET status = 'sent', sent_at = ? WHERE ref LIKE 'event:refund-notice:%'`, now - NOTICE_EVERY_MS - 1)
    await decline(second!)
    const [, mail] = await notices()
    expect(mail!.next_attempt_at).toBeLessThan(now + 60_000)
    expect(mail!.ref).toBe(`event:refund-notice:${second!.id}`)
    // Asking again for the same order adds nothing.
    await inMain((sql) => queueRefundNotice(sql, second!.code, ORIGIN))
    expect((await notices()).map((m) => m.ref)).toEqual([`event:refund-notice:${first!.id}`, `event:refund-notice:${second!.id}`])
  })
})

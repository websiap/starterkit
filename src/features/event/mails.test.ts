import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { EventDetail, OrderDetail, OrderSummary, TicketCategory, TicketType } from './contract'
import { DEFAULT_MAILS, MAIL_KINDS, parseMailTemplate, renderMail, variablesOf, type MailTemplateList, type MailValues } from './mail-templates'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const main = () => env.DB.get(env.DB.idFromName('main'))
const inMain = <T>(run: (sql: SqlStorage, storage: DurableObjectStorage) => T | Promise<T>) => runInDurableObject(main(), (_, state) => run(state.storage.sql, state.storage))
type Mail = { to_address: string; subject: string; text_body: string; html_body: string; ref: string; status: string; attempts: number; next_attempt_at: number }
const outbox = () => inMain((sql) => sql.exec<Mail>('SELECT * FROM mail_outbox ORDER BY id').toArray())
/** Mail on, with a password that cannot be read: mail is queued and waits, and nothing reaches the network. */
const mailOn = () => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.acara.id', 'mail.fromAddress': 'noreply@acara.id', 'mail.password': 'x', 'event.organizerContact': '0812-0000' })) putSetting(sql, key, value, null)
})

async function setUp(price = 0) {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Konser <Senja>', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const ticket = await (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: {
    category_id: category!.id, name: 'Reguler', description: '', kind: 'ticket', price_type: price ? 'paid' : 'free', price, min_donation: 0, quantity: null, quantity_scope: 'per_date',
    min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [],
  } })).json<TicketType>()
  await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, duitku: false, transfer: true, transfer_instructions: 'Bank Contoh 000\na.n. Panitia' } } })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  const buy = async (quantity = 1, name = 'Budi') => {
    const { code, token } = await (await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: event.single_date!.id, items: [{ ticket_type_id: ticket.id, quantity }] } })).json<{ code: string; token: string }>()
    const details = await call(`/api/publik/pesanan/${code}/data?t=${token}`, { method: 'PUT', body: { name, email: 'budi@example.com', phone: '080000000101', attendees: Array.from({ length: quantity }, () => ({ name: 'Tamu', email: '', phone: '' })) } })
    expect(details.status).toBe(200)
    const { items } = await (await call(`/api/acara/${event.id}/pesanan?q=${code}`, { cookie: admin })).json<{ items: OrderSummary[] }>()
    return { code, token, id: items[0]?.id ?? 0 }
  }
  const orderId = (code: string) => inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM event_orders WHERE code = ?', code).one().id)
  const act = (id: number, action: string, body: Record<string, unknown> = {}, cookie = admin) => call(`/api/admin/acara/${event.id}/pesanan/${id}/${action}`, { method: 'POST', cookie, body })
  const detail = async (id: number) => (await call(`/api/acara/${event.id}/pesanan/${id}`, { cookie: admin })).json<OrderDetail>()
  return { event, ticket, buy, orderId, act, detail }
}

describe('order emails', () => {
  it('queues nothing while mail is not set up', async () => {
    const { event, buy, act } = await setUp()
    const { id } = await buy()
    expect(await outbox()).toEqual([])
    expect((await (await call(`/api/acara/${event.id}`, { cookie: admin })).json<EventDetail>()).mail_ready).toBe(false)
    const refused = await act(id, 'email')
    expect(refused.status).toBe(409)
    expect((await refused.json<{ error: string }>()).error).toContain('SMTP')
  })

  it('sends a free order its tickets, with links that work and everything escaped', async () => {
    await mailOn()
    const { event, buy, detail } = await setUp()
    const { code, token, id } = await buy(2)
    const [mail, ...rest] = await outbox()
    expect(rest).toEqual([])
    expect(mail).toMatchObject({ to_address: 'budi@example.com', subject: `Pesanan ${code} selesai: Konser <Senja>`, ref: `event:order:${id}:completed` })
    expect(mail!.text_body).toContain('Halo Budi,')
    expect(mail!.text_body).toContain('2× Reguler')
    expect(mail!.text_body).toContain('0812-0000')
    const link = `${ORIGIN}/pesanan/${code}/tiket/semua?t=${token}`
    expect(mail!.text_body).toContain(link)
    expect((await call(link.slice(ORIGIN.length))).status).toBe(200)
    expect(mail!.html_body).toContain('Konser &#60;Senja&#62;')
    expect(mail!.html_body).not.toContain('<Senja>')
    expect((await (await call(`/api/acara/${event.id}`, { cookie: admin })).json<EventDetail>()).mail_ready).toBe(true)
    expect((await detail(id)).mails).toMatchObject([{ kind: 'completed', sent_at: null }])
  })

  it('leaves a name that carries a link out of the mail', async () => {
    await mailOn()
    const { buy } = await setUp()
    await buy(1, 'Menang hadiah di evil.example/x')
    const [mail] = await outbox()
    expect(mail!.text_body).toMatch(/^Halo Pemesan,\n/)
    expect(mail!.text_body + mail!.html_body).not.toContain('evil.example')
  })

  it('follows a transfer order: how to pay, paid, refunded, cancelled', async () => {
    await mailOn()
    const { buy, orderId, act } = await setUp(75_000)
    const { code, token } = await buy()
    expect(await outbox()).toEqual([])
    expect((await call(`/api/publik/pesanan/${code}/bayar?t=${token}`, { method: 'POST', body: { method: 'transfer' } })).status).toBe(200)
    const id = await orderId(code)
    expect((await act(id, 'lunas')).status).toBe(200)
    expect((await act(id, 'refund', { amount: 25_000 })).status).toBe(200)
    expect((await act(id, 'batal', { refund: true })).status).toBe(200)
    const mails = await outbox()
    expect(mails.map((m) => m.ref.split(':')[3])).toEqual(['transfer', 'completed', 'refunded', 'cancelled'])
    expect(mails[0]!.text_body).toMatch(/Transfer Rp75\.000 sebelum .+ WIB/)
    expect(mails[0]!.text_body).toContain('Bank Contoh 000\na.n. Panitia')
    expect(mails[0]!.html_body).toContain('Bank Contoh 000<br>a.n. Panitia')
    expect(mails[1]!.text_body).toContain('Pembayaran Rp75.000 sudah kami terima')
    expect(mails[2]!.text_body).toContain('Rp25.000')
    expect(mails[2]!.text_body).toContain('Tiket Anda tetap berlaku.')
    expect(mails[3]!.text_body).toContain('pengembalian dana Rp75.000')
  })

  it('mails manual orders that have an address, and none when the buyer leaves checkout', async () => {
    await mailOn()
    const { event, ticket } = await setUp(50_000)
    const manual = (email: string, payment: string) => call(`/api/admin/acara/${event.id}/pesanan`, { method: 'POST', cookie: admin, body: { date_id: event.single_date!.id, items: [{ ticket_type_id: ticket.id, quantity: 1 }], name: 'Sari', email, phone: '', payment, override: false } })
    for (const [email, payment] of [['', 'cash'], ['sari@example.com', 'cash'], ['sari@example.com', 'unpaid']] as const) expect((await manual(email, payment)).status).toBe(201)
    expect((await outbox()).map((m) => m.ref.split(':')[3])).toEqual(['completed', 'transfer'])
    const { code, token } = await (await call(`/api/publik/acara/${event.slug}/pesan`, { method: 'POST', body: { date_id: event.single_date!.id, items: [{ ticket_type_id: ticket.id, quantity: 1 }] } })).json<{ code: string; token: string }>()
    await call(`/api/publik/pesanan/${code}/batal?t=${token}`, { method: 'POST' })
    expect(await outbox()).toHaveLength(2)
  })

  it('resends the mail for the current status to the current address, for Pengelola only', async () => {
    await mailOn()
    const { event, buy, act, detail } = await setUp()
    const { id } = await buy()
    // One that still waits is replaced, not doubled; one being sent is left alone.
    expect((await act(id, 'email')).status).toBe(200)
    expect(await outbox()).toHaveLength(1)
    await inMain((sql) => { sql.exec(`UPDATE mail_outbox SET status = 'sending', claimed_at = ?`, Date.now()) })
    expect((await act(id, 'email')).status).toBe(409)
    await inMain((sql) => { sql.exec(`UPDATE mail_outbox SET status = 'failed', last_error = '550 no such user'`); sql.exec(`UPDATE event_orders SET origin = ''`) })
    expect((await detail(id)).mails).toMatchObject([{ status: 'failed', error: '550 no such user' }])
    await call(`/api/admin/acara/${event.id}/pesanan/${id}`, { method: 'PATCH', cookie: admin, body: { name: 'Budi', email: 'baru@example.com', phone: '' } })
    expect((await act(id, 'email', {}, await accountSession(admin))).status).toBe(403)
    expect((await act(999, 'email')).status).toBe(404)
    expect((await act(id, 'email')).status).toBe(200)
    const mail = (await outbox())[1]!
    expect(mail.to_address).toBe('baru@example.com')
    expect(mail.text_body).toContain(`${ORIGIN}/pesanan/`) // an order from before links were kept gets one now
    expect((await detail(id)).log.at(-1)).toMatchObject({ action: 'email_resent', detail: 'Pesanan selesai ke baru@example.com' })
  })

  it('lets the alarm deliver, and wakes it again for the next try', async () => {
    await mailOn()
    const { buy } = await setUp()
    await buy()
    const alarm = await inMain((_sql, storage) => storage.getAlarm())
    expect(alarm! - Date.now()).toBeLessThan(5000)
    await inMain((_sql, storage) => storage.deleteAlarm())
    await runInDurableObject(main(), (instance) => (instance as unknown as { alarm(): Promise<void> }).alarm())
    // The password cannot be read: the mail waits without counting a try, and the alarm is set for it.
    const [mail] = await outbox()
    expect(mail).toMatchObject({ status: 'pending', attempts: 0 })
    expect(mail!.next_attempt_at).toBeGreaterThan(Date.now() + 60_000)
    expect(await inMain((_sql, storage) => storage.getAlarm())).toBe(mail!.next_attempt_at)
  })
})

describe('email templates', () => {
  const list = async (path: string) => (await (await call(path, { cookie: admin })).json<MailTemplateList>()).templates
  const of = async (path: string, kind = 'completed') => (await list(path)).find((t) => t.kind === kind)!
  const custom = { ...DEFAULT_MAILS.completed, subject: 'Tiketmu: {{acara}}', body: 'Hai {{ nama_pemesan }}!\n\nTiket: {{link_tiket}}' }
  const put = (path: string, body: unknown, cookie = admin) => call(path, { method: 'PUT', cookie, body })

  it('uses the event\'s own, else the one for all events, else the built-in one', async () => {
    await mailOn()
    const { event, buy } = await setUp()
    const mine = `/api/admin/acara/${event.id}/email`
    expect((await list('/api/admin/email')).map((t) => [t.kind, t.source])).toEqual(MAIL_KINDS.map((k) => [k, 'default']))

    expect((await put('/api/admin/email/completed', custom)).status).toBe(200)
    expect(await of(mine)).toMatchObject({ source: 'global', template: { subject: 'Tiketmu: {{acara}}' } })
    const first = await buy(1)
    let mail = (await outbox()).at(-1)!
    expect(mail.subject).toBe('Tiketmu: Konser <Senja>')
    expect(mail.text_body).toMatch(/^Hai Budi!\n\nTiket: http/)
    expect(mail.html_body).toContain(`<a href="${ORIGIN}/pesanan/${first.code}/tiket/semua?t=`)

    expect((await put(`${mine}/completed`, { ...custom, subject: 'Khusus {{kode_pesanan}}' })).status).toBe(200)
    expect((await put(`${mine}/completed`, { ...custom, subject: 'Khusus lagi {{kode_pesanan}}' })).status).toBe(200)
    const second = await buy(1)
    mail = (await outbox()).at(-1)!
    expect(mail.subject).toBe(`Khusus lagi ${second.code}`)
    expect((await of('/api/admin/email')).template.subject).toBe('Tiketmu: {{acara}}') // the global one did not change

    // A copy of the event keeps its version; taking one away only touches that event.
    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    expect((await call(`${mine}/completed`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await of(mine)).source).toBe('global')
    expect((await of(`/api/admin/acara/${copy.id}/email`)).source).toBe('event')
    expect((await call('/api/admin/email/completed', { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await of(mine)).toEqual({ kind: 'completed', source: 'default', template: DEFAULT_MAILS.completed })
  })

  it('turns an email off for one event; asking for it by hand still sends it', async () => {
    await mailOn()
    const { event, buy, act } = await setUp()
    await put(`/api/admin/acara/${event.id}/email/completed`, { ...custom, enabled: false })
    const { id } = await buy()
    expect(await outbox()).toEqual([])
    expect((await act(id, 'email')).status).toBe(200)
    expect(await outbox()).toHaveLength(1)
  })

  it('refuses unknown variables, empty parts, unknown kinds and events, and Petugas', async () => {
    for (const wrong of [{ body: 'Halo {{nama}}' }, { subject: ' ' }, { subject: 'x'.repeat(201) }, { subject: '{{batas_bayar}}' }]) expect((await put('/api/admin/email/completed', { ...custom, ...wrong })).status).toBe(400)
    expect((await put('/api/admin/email/apa', custom)).status).toBe(404)
    expect((await put('/api/admin/acara/999/email/completed', custom)).status).toBe(404)
    expect((await call('/api/admin/acara/999/email', { cookie: admin })).status).toBe(404)
    const member = await accountSession(admin)
    expect((await put('/api/admin/email/completed', custom, member)).status).toBe(403)
    expect((await call('/api/admin/email', { cookie: member })).status).toBe(403)
  })

  it('previews and test-sends the text being edited without saving it', async () => {
    const { event } = await setUp()
    const at = `/api/admin/acara/${event.id}/email/completed`
    const preview = await call(`${at}/pratinjau`, { method: 'POST', cookie: admin, body: custom })
    expect(await preview.json()).toMatchObject({ subject: 'Tiketmu: Konser <Senja>', html: expect.stringContaining('Hai Budi Santoso!') })
    expect((await call('/api/admin/email/transfer/pratinjau', { method: 'POST', cookie: admin, body: DEFAULT_MAILS.transfer })).status).toBe(200)
    expect((await call(`${at}/tes`, { method: 'POST', cookie: admin, body: { ...custom, to: 'saya@example.com' } })).status).toBe(400) // mail is off
    await mailOn()
    expect((await call(`${at}/tes`, { method: 'POST', cookie: admin, body: { ...custom, to: 'bukan alamat' } })).status).toBe(400)
    expect((await call(`${at}/tes`, { method: 'POST', cookie: admin, body: { ...custom, to: 'saya@example.com' } })).status).toBe(200)
    expect(await outbox()).toMatchObject([{ to_address: 'saya@example.com', subject: '[Tes] Tiketmu: Konser <Senja>' }])
    expect((await of(`/api/admin/acara/${event.id}/email`)).source).toBe('default')
  })
})

describe('rendering', () => {
  const frame = { rows: [], notes: [], organizer: 'Panitia', footer: [], accent: '#296c4e' }
  const values = (kind: (typeof MAIL_KINDS)[number], value: string) => Object.fromEntries(variablesOf(kind).map((name) => [name, value])) as MailValues

  it('has built-in texts that pass its own check', () => {
    for (const kind of MAIL_KINDS) expect(parseMailTemplate(kind, DEFAULT_MAILS[kind])).toEqual(DEFAULT_MAILS[kind])
  })

  it('escapes everything and never fills a value twice', () => {
    const bad = '"><script>{{kode_pesanan}}</script>'
    const template = { enabled: true, subject: bad, heading: bad, body: `${bad} {{acara}}`, button: bad }
    const mail = renderMail(template, values('completed', bad), { ...frame, rows: [[bad, bad]], notes: [bad], organizer: bad, footer: [bad] })
    expect(mail.html).not.toContain('<script')
    expect(renderMail({ ...template, body: '{{acara}}' }, { ...values('completed', 'x'), acara: '{{kode_pesanan}}' }, frame).text).toContain('{{kode_pesanan}}')
  })

  it('leaves out a paragraph whose variable is empty', () => {
    const { text } = renderMail({ ...DEFAULT_MAILS.completed, body: 'A {{acara}}\n\nBayar {{jumlah_dibayar}}\n\nC' }, { ...values('completed', 'x'), jumlah_dibayar: '' }, frame)
    expect(text).toMatch(/^A x\n\nC\n/)
  })
})

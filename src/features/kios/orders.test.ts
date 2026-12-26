import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { Editor } from './contract'
import { invalidateStorefront } from './cache'
import { ORDER_MESSAGES, type OrderDetail, type OrderList, type PublicOrder } from './order'
import { expireDue } from './orders'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 4: checkout, orders, transfer. TC-08 (server totals), TC-09 (last stock, expiry), TC-11 (free, email gate),
// TC-12 (unique codes), TC-15 (reported transfer), TC-16 (order page secret), TC-24 (rate limits), TC-25 (list, CSV).
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => inDb((s) => { const value = fn(s.sql); invalidateStorefront(s.sql); return value })

let admin = ''
let home = 0
const enableMail = () => sqlOf((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test' })) putSetting(sql, key, value, null)
  // Unreadable on purpose: mail is "set up" (SPEC 8) but delivery never opens a socket in tests.
  putSetting(sql, 'mail.password', 'x', null)
  sql.exec("UPDATE users SET profile_email = 'kreator@kios.test'")
})
const payment = (changes: Record<string, unknown> = {}) => call('/api/admin/kios/pembayaran', { method: 'PUT', cookie: admin,
  body: { accounts: [{ id: null, bank: 'BCA', number: '1234567890', name: 'Dina Pratiwi' }], uniqueCode: true, expiryHours: 24, ...changes } })

beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  await enableMail()
  expect((await payment()).status).toBe(200)
})

const LINK = { kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }
async function product(changes: Record<string, unknown> = {}) {
  const r = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin,
    body: { pageId: home, title: 'E-Book', priceType: 'fixed', price: 49000, files: [LINK], askName: 'off', ...changes } })
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ product: Product; block: { id: number } }>())
}
const form = (code: string, changes: Record<string, unknown> = {}) => ({ code, quantity: 1, email: 'budi@example.com', method: 'transfer', consent: true, ...changes })
const order = (code: string, changes: Record<string, unknown> = {}, ip = '203.0.113.1') => call('/api/kios/pesanan', { method: 'POST', body: form(code, changes), ip })
async function ordered(code: string, changes: Record<string, unknown> = {}, ip?: string) {
  const r = await order(code, changes, ip)
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<{ number: string; secret: string }>()
}
const refused = async (code: string, changes: Record<string, unknown>, status = 422) => {
  const r = await order(code, changes)
  expect(r.status).toBe(status)
  return (await r.json<{ error: string }>()).error
}
const detail = async (number: string) => (await call(`/api/admin/kios/pesanan/${number}`, { cookie: admin })).json<OrderDetail>()
const act = (number: string, action: string) => call(`/api/admin/kios/pesanan/${number}/aksi`, { method: 'POST', cookie: admin, body: { action } })
const stockOf = (id: number) => sqlOf((sql) => sql.exec<{ stock: number | null }>('SELECT stock FROM kios_products WHERE id = ?', id).one().stock)
const outbox = () => sqlOf((sql) => sql.exec<{ to_address: string; subject: string; text_body: string }>('SELECT to_address, subject, text_body FROM mail_outbox ORDER BY id').toArray())

describe('checkout', () => {
  it('computes every amount on the server and ignores a client price (TC-08)', async () => {
    const { product: p } = await product()
    const o = await ordered(p.code, { price: 1, total: 1, subtotal: 1, quantity: 2 })
    const d = await detail(o.number)
    expect(d).toMatchObject({ subtotal: 98000, discount: 0, method: 'transfer', status: 'pending', items: [{ title: 'E-Book', price: 49000, quantity: 2 }] })
    expect(d.uniqueCode).toBeGreaterThanOrEqual(1)
    expect(d.uniqueCode).toBeLessThanOrEqual(999)
    expect(d.total).toBe(98000 + d.uniqueCode)
    expect(d.bank).toEqual({ bank: 'BCA', number: '1234567890', name: 'Dina Pratiwi' })
    expect(o.number).toMatch(/^KL-\d{6}-0001$/)
    expect(o.secret).toMatch(/^[0-9a-f]{24}$/)
  })

  it('takes a pay-what-you-want amount that reaches the minimum, and refuses less (TC-08)', async () => {
    const { product: p } = await product({ priceType: 'pwyw', minPrice: 20000, suggestedPrice: 50000 })
    expect(await refused(p.code, { amount: 15000 })).toBe('Minimal pembayaran Rp20.000.')
    const o = await ordered(p.code, { amount: 25000 })
    expect((await detail(o.number)).subtotal).toBe(25000)
  })

  it('refuses with the checkout messages', async () => {
    const { product: p } = await product({ askName: 'required', questions: [{ label: 'Jenis usaha', required: true }], maxPerOrder: 2 })
    expect(await refused(p.code, { email: 'bukan-email' })).toBe(ORDER_MESSAGES.email)
    expect(await refused(p.code, { name: '' })).toBe('Nama wajib diisi.')
    expect(await refused(p.code, { name: 'Budi', answers: [''] })).toBe('Jenis usaha wajib diisi.')
    expect(await refused(p.code, { name: 'Budi', answers: ['Kuliner'], quantity: 3 })).toBe('Maksimal 2 per pesanan.')
    expect(await refused(p.code, { name: 'Budi', answers: ['Kuliner'], method: '' })).toBe(ORDER_MESSAGES.method)
    expect(await refused(p.code, { name: 'Budi', answers: ['Kuliner'], method: 'online' })).toBe(ORDER_MESSAGES.method)
    expect(await refused(p.code, { name: 'Budi', answers: ['Kuliner'], consent: false })).toBe(ORDER_MESSAGES.consent)
    const o = await ordered(p.code, { name: 'Budi', answers: ['Kuliner'] })
    expect((await detail(o.number)).answers).toEqual([{ label: 'Jenis usaha', answer: 'Kuliner' }])
  })

  it('takes only an answer from the list for a choice question, and keeps it with the order (TC-66)', async () => {
    const { product: p } = await product({ questions: [{ label: 'Tingkat', required: true, choices: ['Pemula', 'Mahir & "ahli"'] }, { label: 'Tahu dari', required: false, choices: ['Teman'] }, { label: 'Catatan', required: false }] })
    const page = await (await call(`/p/${p.code}/checkout`)).text()
    expect(page).toContain('<select id="q0" name="q0" required=""><option value="">Pilih...</option><option value="Pemula">Pemula</option><option value="Mahir &amp; &quot;ahli&quot;">')
    expect(page).toContain('<input id="q2"')
    expect(await refused(p.code, { answers: ['', 'Teman'] })).toBe('Tingkat wajib diisi.')
    for (const answers of [['pemula'], ['Pemula, Mahir'], ['x'.repeat(600)]]) expect(await refused(p.code, { answers })).toBe(ORDER_MESSAGES.choice('Tingkat'))
    expect(await refused(p.code, { answers: ['Pemula', 'Iklan'] })).toBe(ORDER_MESSAGES.choice('Tahu dari'))
    const o = await ordered(p.code, { answers: ['Mahir & "ahli"', '', 'Bebas'] })
    const answers = [{ label: 'Tingkat', answer: 'Mahir & "ahli"' }, { label: 'Tahu dari', answer: '' }, { label: 'Catatan', answer: 'Bebas' }]
    expect((await detail(o.number)).answers).toEqual(answers)
    // The order keeps its answer when the list changes.
    expect((await call(`/api/admin/kios/produk/${p.id}`, { method: 'PUT', cookie: admin, body: { ...p, questions: [{ label: 'Tingkat', required: true, choices: ['Baru'] }] } })).status).toBe(200)
    expect((await detail(o.number)).answers).toEqual(answers)
    expect(await refused(p.code, { answers: ['Pemula'] })).toBe(ORDER_MESSAGES.choice('Tingkat'))
  })

  it('counts the units of paid orders once, and shows them only when switched on (TC-68)', async () => {
    const { product: p, block } = await product({ price: 5000, stock: 1500, maxPerOrder: 100, addons: [{ id: null, name: 'Bonus', description: '', price: 1000, files: [] }] })
    const sold = async (path = `/p/${p.code}`) => { forgetStorefront(); return /class="k-sold">([^<]*)</.exec(await (await call(path)).text())?.[1] }
    const show = async (showSold: boolean, changes = {}) => expect((await call(`/api/admin/kios/produk/${p.id}`, { method: 'PUT', cookie: admin, body: { ...p, showSold, ...changes } })).status).toBe(200)
    expect(p.showSold).toBe(false)
    await show(true)
    const [a, b, c] = [await ordered(p.code, { quantity: 3, addons: [p.addons[0]!.id] }), await ordered(p.code, { quantity: 2 }), await ordered(p.code, { quantity: 4 })]
    expect([await sold(), await sold('/')]).toEqual([undefined, undefined])
    expect((await act(a.number, 'confirm')).status).toBe(200)
    expect((await act(a.number, 'confirm')).status).toBe(409)
    await act(a.number, 'resend')
    await act(b.number, 'cancel')
    expect([await sold(), await sold('/')]).toEqual(['3 terjual', '3 terjual'])
    // Expired, and then paid after all.
    await inDb((s) => expireDue(s, Date.now() + 25 * 3_600_000))
    expect(await sold()).toBe('3 terjual')
    expect((await act(c.number, 'confirm')).status).toBe(200)
    expect(await sold()).toBe('7 terjual')
    // Counted while it is off too; a free order counts at once.
    await show(false, { price: 0 })
    await ordered(p.code, { method: '', quantity: 100 })
    expect([await sold(), await sold('/')]).toEqual([undefined, undefined])
    await show(true, { layout: 'ringkas' })
    expect([await sold(), await sold('/')]).toEqual(['107 terjual', undefined])
    const copy = await (await call(`/api/admin/kios/blok/${block.id}/aksi`, { method: 'POST', cookie: admin, body: { kind: 'duplicate' } })).json<{ productId: number }>()
    expect(await (await call(`/api/admin/kios/produk/${copy.productId}`, { cookie: admin })).json<Product>()).toMatchObject({ showSold: true, sold: null })
    await sqlOf((sql) => sql.exec('UPDATE kios_products SET sold_count = 1234 WHERE id = ?', p.id))
    expect(await sold()).toBe('1.234 terjual')
  })

  it('sells the last unit once, and expiry gives it back (TC-09)', async () => {
    const { product: p } = await product({ stock: 1 })
    const [a, b] = await Promise.all([order(p.code, {}, '203.0.113.7'), order(p.code, { email: 'sari@example.com' }, '203.0.113.8')])
    expect([a.status, b.status].filter((s) => s === 201)).toHaveLength(1)
    expect((await (a.status === 201 ? b : a).json<{ error: string }>()).error).toBe(ORDER_MESSAGES.stock)
    expect(await stockOf(p.id)).toBe(0)
    expect(await refused(p.code, { email: 'ani@example.com' })).toBe(ORDER_MESSAGES.stock)
    const won = await (a.status === 201 ? a : b).json<{ number: string }>()
    const expired = await inDb((s) => expireDue(s, Date.now() + 25 * 3_600_000))
    expect(expired).toBe(1)
    expect(await stockOf(p.id)).toBe(1)
    expect((await detail(won.number)).status).toBe('expired')
    // The product page sells again: the cached stock was cleared.
    forgetStorefront()
    expect(await (await call(`/p/${p.code}`)).text()).toContain('Sisa 1')
  })

  it('makes a free order paid at once and mails the buyer and the creator (TC-11)', async () => {
    const { product: p } = await product({ price: 0 })
    const o = await ordered(p.code, { method: '' })
    expect(await detail(o.number)).toMatchObject({ status: 'paid', method: 'free', total: 0 })
    const mail = await outbox()
    expect(mail.map((m) => m.to_address)).toEqual(['budi@example.com', 'kreator@kios.test'])
    expect(mail[0].subject).toContain('siap diakses')
    expect(mail[0].text_body).toContain('/member')
  })

  it('refuses every order while email is not set up, and the product page says so (TC-11)', async () => {
    const { product: p } = await product({ price: 0 })
    await sqlOf((sql) => putSetting(sql, 'mail.enabled', false, null))
    forgetStorefront()
    expect(await refused(p.code, { method: '' })).toBe(ORDER_MESSAGES.closed)
    expect(await (await call(`/p/${p.code}`)).text()).toContain('Toko belum menerima pesanan.')
    const checkout = await (await call(`/p/${p.code}/checkout`)).text()
    expect(checkout).toContain('Toko belum menerima pesanan.')
    expect(checkout).not.toContain('id="k-buy"')
  })

  it('never gives two unpaid transfer orders of one amount the same unique code (TC-12)', async () => {
    const { product: p } = await product({ price: 1000 })
    // Leave only two free codes: 1 and 2.
    await sqlOf((sql) => {
      for (let code = 3; code <= 999; code++) {
        sql.exec(`INSERT INTO kios_orders (number, secret, email, subtotal, unique_code, total, method, status, created_at, updated_at)
          VALUES (?, ?, 'x@example.com', 1000, ?, ?, 'transfer', 'pending', 0, 0)`, `KL-000000-${code}`, 'a'.repeat(24), code, 1000 + code)
      }
    })
    const a = await ordered(p.code, { email: 'a@example.com' }, '203.0.113.21')
    const b = await ordered(p.code, { email: 'b@example.com' }, '203.0.113.22')
    const codes = [(await detail(a.number)).uniqueCode, (await detail(b.number)).uniqueCode].sort()
    expect(codes).toEqual([1, 2])
  })

  it('answers 404 for a hidden, deleted, or out-of-window product (TC-07)', async () => {
    const { product: p, block } = await product()
    await call(`/api/admin/kios/blok/${block.id}/aksi`, { method: 'POST', cookie: admin, body: { kind: 'toggle', field: 'visible' } })
    expect((await order(p.code)).status).toBe(404)
    forgetStorefront()
    expect((await call(`/p/${p.code}/checkout`)).status).toBe(404)
  })

  it('limits orders per client and per email (TC-24)', async () => {
    const { product: p } = await product()
    for (let i = 0; i < 5; i++) await ordered(p.code, {}, `198.51.100.${i}`)
    expect(await refused(p.code, {}, 429)).toBe(ORDER_MESSAGES.limited)
    for (let i = 0; i < 10; i++) await ordered(p.code, { email: `u${i}@example.com` }, '198.51.100.99')
    const r = await order(p.code, { email: 'baru@example.com' }, '198.51.100.99')
    expect(r.status).toBe(429)
  })
})

describe('order page and transfer', () => {
  it('needs the right secret and never shows files or links (TC-16)', async () => {
    const { product: p } = await product()
    const o = await ordered(p.code)
    expect((await call(`/pesanan/${o.number}?s=${'0'.repeat(24)}`)).status).toBe(404)
    expect((await call(`/pesanan/${o.number}`)).status).toBe(404)
    const page = await call(`/pesanan/${o.number}?s=${o.secret}`)
    expect(page.status).toBe(200)
    const text = await page.text()
    expect(text).toContain(o.number)
    expect(text).toContain('1234567890')
    expect(text).toContain('Sudah Transfer')
    expect(text).not.toContain('drive.example.com')
    expect(page.headers.get('Cache-Control')).toBe('no-store')
  })

  it('a reported transfer does not expire; reject and confirm move it (TC-15)', async () => {
    const { product: p } = await product({ stock: 3 })
    const o = await ordered(p.code)
    const report = (body: Record<string, unknown>) => call(`/api/kios/pesanan/${o.number}/transfer`, { method: 'POST', body })
    expect((await report({ secret: 'f'.repeat(24), sender: 'Budi', bank: 'BCA' })).status).toBe(404)
    expect((await report({ secret: o.secret, sender: '', bank: 'BCA' })).status).toBe(422)
    const reported = await report({ secret: o.secret, sender: 'Budi Santoso', bank: 'BCA' })
    expect(reported.status).toBe(200)
    expect((await reported.json<PublicOrder>()).status).toBe('reported')
    expect((await outbox()).some((m) => m.to_address === 'kreator@kios.test' && m.subject.includes('Konfirmasi transfer'))).toBe(true)

    expect(await inDb((s) => expireDue(s, Date.now() + 30 * 24 * 3_600_000))).toBe(0)
    expect((await detail(o.number)).status).toBe('reported')

    expect((await act(o.number, 'reject')).status).toBe(200)
    expect((await detail(o.number)).status).toBe('pending')
    expect((await report({ secret: o.secret, sender: 'Budi Santoso', bank: 'BCA' })).status).toBe(200)
    const confirmed = await act(o.number, 'confirm')
    expect(confirmed.status).toBe(200)
    const d = await confirmed.json<OrderDetail>()
    expect(d.status).toBe('paid')
    expect(d.paidAt).not.toBeNull()
    expect(d.events.map((e) => e.type)).toEqual(['created', 'reported', 'rejected', 'reported', 'paid'])
    // Paid happens once: a second confirmation is refused and mails nothing.
    const before = (await outbox()).length
    expect((await act(o.number, 'confirm')).status).toBe(409)
    expect((await outbox()).length).toBe(before)
    expect(await stockOf(p.id)).toBe(2)
  })

  it('cancels an unpaid order and gives its stock back; a late transfer still pays an expired order', async () => {
    const { product: p } = await product({ stock: 1 })
    const a = await ordered(p.code)
    expect((await act(a.number, 'cancel')).status).toBe(200)
    expect(await stockOf(p.id)).toBe(1)
    const b = await ordered(p.code, { email: 'sari@example.com' })
    await inDb((s) => expireDue(s, Date.now() + 25 * 3_600_000))
    const c = await ordered(p.code, { email: 'ani@example.com' })
    expect(await stockOf(p.id)).toBe(0)
    const late = await (await act(b.number, 'confirm')).json<OrderDetail>()
    expect(late).toMatchObject({ status: 'paid', stockShort: 1 })
    expect(late.events.some((e) => e.type === 'stock')).toBe(true)
    expect((await detail(c.number)).status).toBe('pending')
  })

  it('sends the email of a paid or waiting order again, and of no other', async () => {
    const { product: p } = await product({ price: 0 })
    const o = await ordered(p.code, { method: '' })
    expect((await outbox()).at(-1)!.to_address).toBe('kreator@kios.test')
    expect((await act(o.number, 'resend')).status).toBe(200)
    expect((await outbox()).at(-1)).toMatchObject({ to_address: 'budi@example.com', subject: `Pesanan ${o.number}: siap diakses` })
    const { product: q } = await product()
    const unpaid = await ordered(q.code, { email: 'sari@example.com' })
    expect((await act(unpaid.number, 'resend')).status).toBe(200)
    expect((await outbox()).at(-1)).toMatchObject({ to_address: 'sari@example.com', subject: `Pesanan ${unpaid.number}: menunggu pembayaran` })
    await act(unpaid.number, 'cancel')
    expect((await act(unpaid.number, 'resend')).status).toBe(409)
  })
})

describe('/admin/pesanan', () => {
  it('filters by status, search, date, and product, and the CSV holds the same orders (TC-25)', async () => {
    const { product: a } = await product({ title: 'E-Book A' })
    const { product: b } = await product({ title: 'Template B', price: 0 })
    const o1 = await ordered(a.code, { email: 'budi@example.com' }, '192.0.2.1')
    const o2 = await ordered(a.code, { email: 'sari@example.com' }, '192.0.2.2')
    const o3 = await ordered(b.code, { email: 'ani@example.com', method: '' }, '192.0.2.3')
    await act(o2.number, 'cancel')
    const list = async (query: string) => (await call(`/api/admin/kios/pesanan?${query}`, { cookie: admin })).json<OrderList>()
    const numbers = (l: OrderList) => l.items.map((o) => o.number)

    const all = await list('')
    expect(numbers(all)).toEqual([o3.number, o2.number, o1.number])
    expect(all.counts).toEqual({ all: 3, pending: 1, reported: 0, paid: 1, closed: 1 })
    expect(numbers(await list('tab=pending'))).toEqual([o1.number])
    expect(numbers(await list('tab=paid'))).toEqual([o3.number])
    expect(numbers(await list('tab=closed'))).toEqual([o2.number])
    expect(numbers(await list('q=SARI'))).toEqual([o2.number])
    expect(numbers(await list(`q=${o1.number}`))).toEqual([o1.number])
    expect(numbers(await list(`product=${b.id}`))).toEqual([o3.number])
    expect(numbers(await list('from=2000-01-01&to=2000-01-02'))).toEqual([])
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(Date.now())
    expect(numbers(await list(`from=${today}&to=${today}`))).toHaveLength(3)

    const csv = await call(`/api/admin/kios/pesanan/csv?product=${a.id}`, { cookie: admin })
    expect(csv.headers.get('Content-Type')).toContain('text/csv')
    const lines = (await csv.text()).trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain(o2.number)
    expect(lines[2]).toContain(o1.number)
    expect(lines[2]).toContain('Menunggu Pembayaran')
  })

  it('keeps a note and refuses visitors', async () => {
    const { product: p } = await product()
    const o = await ordered(p.code)
    const saved = await call(`/api/admin/kios/pesanan/${o.number}`, { method: 'PATCH', cookie: admin, body: { note: 'Cek mutasi sore.' } })
    expect((await saved.json<OrderDetail>()).note).toBe('Cek mutasi sore.')
    expect((await call('/api/admin/kios/pesanan')).status).toBe(401)
    expect((await call(`/api/admin/kios/pesanan/${o.number}`)).status).toBe(401)
  })
})

describe('payment settings', () => {
  it('saves bank accounts, unique code, and expiry with their rules', async () => {
    const r = await (await call('/api/admin/kios/pembayaran', { cookie: admin })).json<{ accounts: unknown[]; mailReady: boolean }>()
    expect(r).toMatchObject({ accounts: [{ bank: 'BCA' }], mailReady: true })
    expect((await payment({ expiryHours: 0 })).status).toBe(422)
    expect((await payment({ accounts: [{ id: null, bank: 'BCA', number: 'abc', name: 'X' }] })).status).toBe(422)
    expect((await payment({ accounts: Array.from({ length: 11 }, () => ({ id: null, bank: 'BCA', number: '1', name: 'X' })) })).status).toBe(422)
    const { product: p } = await product()
    await payment({ uniqueCode: false, expiryHours: 2 })
    const o = await ordered(p.code)
    const d = await detail(o.number)
    expect(d.uniqueCode).toBe(0)
    expect(d.expiresAt! - d.createdAt).toBe(2 * 3_600_000)
    // Without a bank account there is no way to pay a priced product.
    await payment({ accounts: [] })
    expect(await refused(p.code, { email: 'sari@example.com' })).toBe(ORDER_MESSAGES.method)
  })
})

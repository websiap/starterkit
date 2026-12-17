import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { Editor } from './contract'
import { invalidateStorefront } from './cache'
import type { OrderDetail } from './order'
import { expireDue } from './orders'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { dayOf } from './time'
import { readVoucher, VOUCHER_MESSAGES, voucherDiscount, type Voucher, type VoucherList, type VoucherTerms } from './voucher'
import { VOUCHER_ATTEMPTS } from './vouchers'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 7: vouchers. TC-10 (each rule refuses with its message; the discount never exceeds the subtotal), and the
// voucher half of TC-09 (expiry releases its use). Setup as orders.test.ts.
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => inDb((s) => { const value = fn(s.sql); invalidateStorefront(s.sql); return value })

let admin = ''
let home = 0
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  await sqlOf((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test' })) putSetting(sql, key, value, null)
    putSetting(sql, 'mail.password', 'x', null)
    sql.exec("UPDATE users SET profile_email = 'kreator@kios.test'")
  })
  const r = await call('/api/admin/kios/pembayaran', { method: 'PUT', cookie: admin,
    body: { accounts: [{ id: null, bank: 'BCA', number: '1234567890', name: 'Dina Pratiwi' }], uniqueCode: false, expiryHours: 24 } })
  expect(r.status).toBe(200)
})

const LINK = { kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }
async function product(changes: Record<string, unknown> = {}) {
  const r = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin,
    body: { pageId: home, title: 'E-Book', priceType: 'fixed', price: 50000, files: [LINK], askName: 'off', ...changes } })
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ product: Product }>()).product
}
const shift = (days: number) => dayOf(Date.now() + days * 86_400_000, 'Asia/Jakarta')
const voucherBody = (changes: Record<string, unknown> = {}) => ({ name: 'Diskon pembuka', code: 'HEMAT10', kind: 'percent', value: 10, ...changes })
const saveVoucher = (changes: Record<string, unknown> = {}, id?: number) =>
  call(id ? `/api/admin/kios/voucher/${id}` : '/api/admin/kios/voucher', { method: id ? 'PUT' : 'POST', cookie: admin, body: voucherBody(changes) })
async function voucher(changes: Record<string, unknown> = {}) {
  const r = await saveVoucher(changes)
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<Voucher>()
}
const order = (code: string, changes: Record<string, unknown> = {}, ip = '203.0.113.1') => call('/api/kios/pesanan', { method: 'POST', ip,
  body: { code, quantity: 1, email: 'budi@example.com', method: 'transfer', consent: true, ...changes } })
const refused = async (code: string, changes: Record<string, unknown>) => {
  const r = await order(code, changes)
  expect(r.status).toBe(422)
  return (await r.json<{ error: string }>()).error
}
const detail = async (number: string) => (await call(`/api/admin/kios/pesanan/${number}`, { cookie: admin })).json<OrderDetail>()
const apply = (productCode: string, code: string, ip = '203.0.113.9') => call('/api/kios/voucher', { method: 'POST', ip, body: { product: productCode, code } })
const list = async () => (await call('/api/admin/kios/voucher', { cookie: admin })).json<VoucherList>()

describe('voucher rules', () => {
  const terms = (changes: Partial<VoucherTerms> = {}): VoucherTerms => ({ code: 'X10', name: 'X', kind: 'percent', value: 10, maxAmount: null, minTotal: 0, ...changes })

  it('never takes more than the subtotal, rounds a percentage down, and stops at its maximum (TC-10)', () => {
    expect(voucherDiscount(terms(), 49999)).toBe(4999)
    expect(voucherDiscount(terms({ maxAmount: 3000 }), 50000)).toBe(3000)
    expect(voucherDiscount(terms({ value: 100 }), 50000)).toBe(50000)
    expect(voucherDiscount(terms({ kind: 'amount', value: 80000 }), 50000)).toBe(50000)
    expect(voucherDiscount(terms({ kind: 'amount', value: 5000, minTotal: 60000 }), 50000)).toBe(0)
    // A total of Rp1 to Rp999 cannot be paid: the discount leaves Rp1.000.
    expect(voucherDiscount(terms({ kind: 'amount', value: 49500 }), 50000)).toBe(49000)
    expect(voucherDiscount(terms(), 0)).toBe(0)
  })

  it('refuses a form with its messages', () => {
    const M = VOUCHER_MESSAGES
    const error = (changes: Record<string, unknown>) => { const r = readVoucher(voucherBody(changes)); return r.ok ? null : r.error }
    expect(error({ name: ' ' })).toBe(M.name)
    expect(error({ code: 'AB' })).toBe(M.code)
    expect(error({ code: 'HEMAT 10' })).toBe(M.code)
    expect(error({ code: 'A'.repeat(21) })).toBe(M.code)
    expect(error({ value: 0 })).toBe(M.percent)
    expect(error({ value: 101 })).toBe(M.percent)
    expect(error({ kind: 'amount', value: '' })).toBe(M.amount)
    expect(error({ startDay: '2026-12-10', endDay: '2026-12-09' })).toBe(M.window)
    expect(error({ startDay: '2026-02-30' })).toBe(M.day)
    const ok = readVoucher(voucherBody({ code: ' hemat10 ', kind: 'amount', value: '5.000', maxAmount: 9000, quota: '', startDay: '2026-12-10', endDay: '2026-12-10' }))
    expect(ok).toEqual({ ok: true, value: { name: 'Diskon pembuka', code: 'HEMAT10', kind: 'amount', value: 5000, maxAmount: null, minTotal: 0, quota: null,
      startDay: '2026-12-10', endDay: '2026-12-10', productIds: [], shown: true } })
  })
})

describe('vouchers', () => {
  it('saves, lists with use, refuses a taken code, and deletes', async () => {
    const p = await product()
    const v = await voucher({ productIds: [p.id], quota: 5 })
    expect(v).toMatchObject({ code: 'HEMAT10', productIds: [p.id], quota: 5, used: 0 })
    expect((await (await saveVoucher({ code: 'hemat10', name: 'Lain' })).json<{ error: string }>()).error).toBe(VOUCHER_MESSAGES.taken)
    const other = await voucher({ code: 'LAIN' })
    expect((await saveVoucher({ code: 'HEMAT10' }, other.id)).status).toBe(422)
    expect((await saveVoucher({ productIds: [99999] })).status).toBe(422)
    const changed = await saveVoucher({ name: 'Diskon akhir tahun', value: 20 }, v.id)
    expect(changed.status).toBe(200)
    expect(await changed.json<Voucher>()).toMatchObject({ name: 'Diskon akhir tahun', value: 20, productIds: [] })
    const listed = await list()
    expect(listed.vouchers.map((x) => x.code)).toEqual(['LAIN', 'HEMAT10'])
    expect(listed.products).toEqual([{ id: p.id, title: 'E-Book' }])
    expect((await call(`/api/admin/kios/voucher/${other.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`/api/admin/kios/voucher/${other.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call('/api/admin/kios/voucher')).status).toBe(401)
  })

  it('lowers the order total on the server, and each rule refuses with its message (TC-10)', async () => {
    const p = await product()
    const other = await product({ title: 'Template' })
    await voucher({ maxAmount: 4000 })
    await voucher({ code: 'BESOK', startDay: shift(1) })
    await voucher({ code: 'KEMARIN', endDay: shift(-1) })
    await voucher({ code: 'MINIMAL', kind: 'amount', value: 5000, minTotal: 60000 })
    await voucher({ code: 'KHUSUS', productIds: [other.id] })
    await voucher({ code: 'SEKALI', quota: 1 })
    const M = VOUCHER_MESSAGES
    expect(await refused(p.code, { voucher: 'TIDAKADA' })).toBe(M.missing)
    expect(await refused(p.code, { voucher: 'BESOK' })).toBe(M.over)
    expect(await refused(p.code, { voucher: 'KEMARIN' })).toBe(M.over)
    expect(await refused(p.code, { voucher: 'MINIMAL' })).toBe('Minimal belanja Rp60.000.')
    expect(await refused(p.code, { voucher: 'KHUSUS' })).toBe(M.notFor)

    const r = await order(p.code, { voucher: 'hemat10', discount: 50000, total: 1 })
    expect(r.status).toBe(201)
    const d = await detail((await r.json<{ number: string }>()).number)
    expect(d).toMatchObject({ subtotal: 50000, discount: 4000, voucherCode: 'HEMAT10', total: 46000 })
    // Two units reach the minimum.
    const two = await order(p.code, { voucher: 'MINIMAL', quantity: 2, email: 'sari@example.com' })
    expect(two.status).toBe(201)
    expect(await detail((await two.json<{ number: string }>()).number)).toMatchObject({ subtotal: 100000, discount: 5000, total: 95000 })

    // The voucher runs out, and its expired order gives its use back (TC-09).
    expect((await order(p.code, { voucher: 'SEKALI', email: 'ani@example.com' }, '203.0.113.2')).status).toBe(201)
    expect(await refused(p.code, { voucher: 'SEKALI', email: 'dewi@example.com' })).toBe(M.quota)
    expect((await list()).vouchers.find((v) => v.code === 'SEKALI')?.used).toBe(1)
    await inDb((s) => expireDue(s, Date.now() + 25 * 3_600_000))
    expect((await list()).vouchers.find((v) => v.code === 'SEKALI')?.used).toBe(0)
    expect((await order(p.code, { voucher: 'SEKALI', email: 'dewi@example.com' }, '203.0.113.3')).status).toBe(201)
  })

  it('makes an order free when the voucher takes the whole subtotal', async () => {
    const p = await product()
    await voucher({ code: 'GRATIS', value: 100 })
    const r = await order(p.code, { voucher: 'GRATIS', method: '' })
    expect(r.status).toBe(201)
    expect(await detail((await r.json<{ number: string }>()).number)).toMatchObject({ discount: 50000, total: 0, method: 'free', status: 'paid' })
  })

  it('answers the checkout\'s "Pakai" with the terms, and limits it per client', async () => {
    const p = await product()
    await voucher({ maxAmount: 4000, minTotal: 20000 })
    const ok = await apply(p.code, ' hemat10 ')
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ code: 'HEMAT10', name: 'Diskon pembuka', kind: 'percent', value: 10, maxAmount: 4000, minTotal: 20000 })
    expect((await (await apply(p.code, 'TIDAKADA')).json<{ error: string }>()).error).toBe(VOUCHER_MESSAGES.missing)
    expect((await apply('aaaaaaaaaaaa', 'HEMAT10')).status).toBe(404)
    for (let i = 0; i < VOUCHER_ATTEMPTS; i++) expect((await apply(p.code, 'TEBAK', '203.0.113.50')).status).toBe(422)
    expect((await apply(p.code, 'HEMAT10', '203.0.113.50')).status).toBe(429)
  })

  it('shows public vouchers that run today on the product page and checkout, never private ones', async () => {
    const p = await product()
    await voucher({ minTotal: 20000 })
    await voucher({ code: 'RAHASIA', shown: false })
    await voucher({ code: 'NANTI', startDay: shift(2) })
    await voucher({ code: 'HABIS', endDay: shift(-1) })
    forgetStorefront()
    const page = await (await call(`/p/${p.code}`)).text()
    expect(page).toContain('<b>HEMAT10</b>')
    expect(page).toContain('minimal belanja Rp20.000')
    expect(page).not.toContain('RAHASIA')
    expect(page).not.toContain('NANTI')
    expect(page).not.toContain('HABIS')
    const checkout = await (await call(`/p/${p.code}/checkout`)).text()
    expect(checkout).toContain('data-voucher="HEMAT10"')
    expect(checkout).toContain('id="voucher"')
    expect(checkout).not.toContain('RAHASIA')
  })
})

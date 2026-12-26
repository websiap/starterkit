import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { cacheControlUntil, invalidateStorefront, PUBLIC_CACHE_CONTROL } from './cache'
import type { Editor } from './contract'
import { countdownText, FLASH_MESSAGES } from './flash'
import { ORDER_MESSAGES, type OrderDetail } from './order'
import { expireDue } from './orders'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { fromLocalTime, toLocalTime } from './time'
import type { Voucher } from './voucher'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 11: flash sales. TC-26 (form rules), TC-27 (price before, during, after), TC-28 (the total the buyer saw),
// TC-29 (quota), TC-30 (vouchers), TC-31 (cache time). A sale's times are moved in the database instead of waiting.
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => inDb((s) => { const value = fn(s.sql); invalidateStorefront(s.sql); return value })

const MINUTE = 60_000, HOUR = 60 * MINUTE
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

const sale = (changes: Record<string, unknown> = {}) => ({ price: 30000, startsAt: Date.now() - HOUR, endsAt: Date.now() + HOUR, quota: null, ...changes })
const body = (changes: Record<string, unknown> = {}) => ({ title: 'E-Book', priceType: 'fixed', price: 50000, askName: 'off',
  files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }], ...changes })
const add = (changes: Record<string, unknown>) => call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, ...body(changes) } })
async function product(changes: Record<string, unknown> = {}) {
  const r = await add(changes)
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ product: Product }>()).product
}
const save = (id: number, changes: Record<string, unknown>) => call(`/api/admin/kios/produk/${id}`, { method: 'PUT', cookie: admin, body: body(changes) })
const read = async (id: number) => (await call(`/api/admin/kios/produk/${id}`, { cookie: admin })).json<Product & { blockId: number }>()
/** Moves the product's sale in time, as if the clock had. */
const move = async (id: number, startsAt: number, endsAt: number) => {
  await sqlOf((sql) => sql.exec('UPDATE kios_flash_sales SET starts_at = ?, ends_at = ? WHERE product_id = ?', startsAt, endsAt, id))
  forgetStorefront()
}
const soldOf = (id: number) => sqlOf((sql) => sql.exec<{ sold: number }>('SELECT sold FROM kios_flash_sales WHERE product_id = ?', id).one().sold)
const order = (code: string, changes: Record<string, unknown> = {}, ip = '203.0.113.1') => call('/api/kios/pesanan', { method: 'POST', ip,
  body: { code, quantity: 1, email: 'budi@example.com', method: 'transfer', consent: true, ...changes } })
async function ordered(code: string, changes: Record<string, unknown> = {}, ip?: string) {
  const r = await order(code, changes, ip)
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<{ number: string; secret: string }>()
}
const detail = async (number: string) => (await call(`/api/admin/kios/pesanan/${number}`, { cookie: admin })).json<OrderDetail>()
const act = (number: string, action: string) => call(`/api/admin/kios/pesanan/${number}/aksi`, { method: 'POST', cookie: admin, body: { action } })
const page = async (path: string) => { forgetStorefront(); const r = await call(path); return { text: await r.text(), cache: r.headers.get('Cache-Control') } }
const orders = () => sqlOf((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM kios_orders').one().n)

describe('the flash sale form', () => {
  it('refuses each broken rule with its message (TC-26)', async () => {
    const refused = async (flash: unknown, changes: Record<string, unknown> = {}) => {
      const r = await add({ flash, ...changes })
      expect(r.status).toBe(422)
      return (await r.json<{ error: string }>()).error
    }
    expect(await refused(sale(), { priceType: 'pwyw', minPrice: 0 })).toBe(FLASH_MESSAGES.product)
    expect(await refused(sale(), { price: 1000 })).toBe(FLASH_MESSAGES.product)
    expect(await refused(sale(), { price: 0 })).toBe(FLASH_MESSAGES.product)
    expect(await refused(sale({ price: 999 }))).toBe(FLASH_MESSAGES.minimum)
    expect(await refused(sale({ price: null }))).toBe(FLASH_MESSAGES.minimum)
    expect(await refused(sale({ price: 50000 }))).toBe(FLASH_MESSAGES.lower)
    expect(await refused(sale({ startsAt: null }))).toBe(FLASH_MESSAGES.times)
    expect(await refused(sale({ endsAt: 'besok' }))).toBe(FLASH_MESSAGES.times)
    expect(await refused(sale({ startsAt: Date.now() + 2 * HOUR }))).toBe(FLASH_MESSAGES.order)
    expect(await refused(sale({ startsAt: Date.now() - 2 * HOUR, endsAt: Date.now() - HOUR }))).toBe(FLASH_MESSAGES.past)
    for (const quota of [0, 1.5, 1_000_001]) expect(await refused(sale({ quota }))).toBe(FLASH_MESSAGES.quota)
  })

  it('refuses a selling price lowered to or below the sale price, scheduled or running (TC-26)', async () => {
    for (const startsAt of [Date.now() - HOUR, Date.now() + HOUR / 2]) {
      const p = await product({ flash: sale({ startsAt }) })
      const r = await save(p.id, { price: 30000, flash: p.flash })
      expect(r.status).toBe(422)
      expect((await r.json<{ error: string }>()).error).toBe(FLASH_MESSAGES.lower)
      expect((await read(p.id)).price).toBe(50000)
    }
  })

  it('changes a running sale, stops it, starts a new one, and is not duplicated', async () => {
    const p = await product({ flash: sale({ quota: 5 }) })
    expect(p.flash).toMatchObject({ price: 30000, quota: 5, sold: 0 })
    await ordered(p.code, { quantity: 2 })
    expect((await save(p.id, { flash: { ...p.flash, price: 25000, quota: 8 } })).status).toBe(200)
    expect((await read(p.id)).flash).toMatchObject({ id: p.flash!.id, price: 25000, quota: 8, sold: 2 })

    const { blockId } = await read(p.id)
    expect((await call(`/api/admin/kios/blok/${blockId}/aksi`, { method: 'POST', cookie: admin, body: { kind: 'duplicate' } })).status).toBeLessThan(300)
    expect(await sqlOf((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM kios_products').one().n)).toBe(2)
    expect(await sqlOf((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM kios_flash_sales').one().n)).toBe(1)

    const stopped = await call(`/api/admin/kios/produk/${p.id}/flash-sale`, { method: 'DELETE', cookie: admin })
    expect(stopped.status).toBe(200)
    expect((await stopped.json<Product>()).flash).toBeNull()
    expect((await page(`/p/${p.code}`)).text).not.toContain('Flash Sale')
    expect((await call(`/api/admin/kios/produk/${p.id}/flash-sale`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    expect((await call('/api/admin/kios/produk/999/flash-sale', { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call(`/api/admin/kios/produk/${p.id}/flash-sale`, { method: 'DELETE' })).status).toBe(401)

    expect((await save(p.id, { flash: sale({ price: 20000 }) })).status).toBe(200)
    expect((await read(p.id)).flash).toMatchObject({ price: 20000, sold: 0 })
    // Saving the form without a sale stops the running one too.
    expect((await save(p.id, {})).status).toBe(200)
    expect((await read(p.id)).flash).toBeNull()
  })

  it('reads the times in the store zone', () => {
    const at = Date.UTC(2026, 11, 26, 13, 30)
    expect(toLocalTime(at, 'Asia/Jakarta')).toBe('2026-12-26T20:30')
    expect(toLocalTime(at, 'Asia/Jayapura')).toBe('2026-12-26T22:30')
    expect(fromLocalTime('2026-12-26T20:30', 'Asia/Jakarta')).toBe(at)
    expect(fromLocalTime('', 'Asia/Jakarta')).toBeNull()
  })
})

describe('the price of the moment', () => {
  it('is right before, during, and after a sale, on every page and in the order (TC-27)', async () => {
    const p = await product({ comparePrice: 80000, flash: sale() })
    const now = Date.now()

    await move(p.id, now + HOUR, now + 2 * HOUR)
    for (const path of ['/', `/p/${p.code}`, `/p/${p.code}/checkout`]) {
      const { text } = await page(path)
      expect(text, path).toContain('Rp50.000')
      for (const secret of ['30.000', '30000', 'data-ends', 'k-flash-tag']) expect(text, path).not.toContain(secret)
    }
    expect(await detail((await ordered(p.code)).number)).toMatchObject({ subtotal: 50000, flashSale: false })

    await move(p.id, now - HOUR, now + HOUR)
    expect((await page('/')).text).toContain('Rp30.000<s>Rp50.000</s>')
    expect((await page('/')).text).toContain('k-flash-tag')
    const shown = (await page(`/p/${p.code}`)).text
    expect(shown).toContain('Rp30.000<s>Rp50.000</s>')
    expect(shown).toContain('Berakhir dalam')
    expect(shown).not.toContain('Rp80.000')
    const checkout = (await page(`/p/${p.code}/checkout`)).text
    expect(checkout).toContain('Beli Sekarang - Rp30.000')
    const o = await ordered(p.code, { quantity: 2, expectedTotal: 60000 })
    expect(await detail(o.number)).toMatchObject({ subtotal: 60000, total: 60000, flashSale: true, items: [{ price: 30000, quantity: 2 }] })

    await move(p.id, now - 2 * HOUR, now - 1000)
    for (const path of ['/', `/p/${p.code}`]) {
      const { text } = await page(path)
      expect(text).toContain('Rp50.000<s>Rp80.000</s>')
      expect(text).not.toContain('Flash Sale')
    }
    expect((await detail((await ordered(p.code)).number)).subtotal).toBe(50000)
    // The order made during the sale keeps its price (TC-28).
    expect(await detail(o.number)).toMatchObject({ total: 60000, status: 'pending' })
  })

  it('refuses an order whose total is not the one the buyer saw, and writes nothing (TC-28)', async () => {
    const p = await product({ stock: 5, flash: sale() })
    await move(p.id, Date.now() - 2 * HOUR, Date.now() - 1000)
    const r = await order(p.code, { expectedTotal: 30000 })
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: ORDER_MESSAGES.changed, product: { price: 50000, sale: null } })
    expect(await orders()).toBe(0)
    expect((await read(p.id)).stock).toBe(5)
    // The same for an ordinary price change.
    expect((await save(p.id, { price: 55000 })).status).toBe(200)
    expect((await order(p.code, { expectedTotal: 50000 })).status).toBe(409)
    expect((await order(p.code, { expectedTotal: 'murah' })).status).toBe(409)
    await ordered(p.code, { expectedTotal: 55000 })
  })

  it('never leaves a scheduled sale in the answer about a changed price', async () => {
    const p = await product({ flash: sale({ startsAt: Date.now() + HOUR / 2 }) })
    const answer = await (await order(p.code, { expectedTotal: 1 })).text()
    expect(answer).toContain('"sale":null')
    expect(answer).not.toContain('30000')
  })
})

describe('the quota', () => {
  it('sells its last unit once, and expiry and cancelling give it back (TC-29)', async () => {
    const p = await product({ flash: sale({ quota: 1 }) })
    expect((await page(`/p/${p.code}`)).text).toContain('Sisa 1 dengan harga flash sale')
    const [a, b] = await Promise.all([order(p.code, { expectedTotal: 30000 }), order(p.code, { expectedTotal: 30000, email: 'sari@example.com' }, '203.0.113.2')])
    expect([a.status, b.status].sort()).toEqual([201, 409])
    // Used up: the selling price is back.
    expect((await page(`/p/${p.code}`)).text).not.toContain('Flash Sale')
    const won = await (a.status === 201 ? a : b).json<{ number: string }>()
    await act(won.number, 'cancel')
    expect(await soldOf(p.id)).toBe(0)

    const second = await ordered(p.code, { expectedTotal: 30000 })
    expect(await inDb((s) => expireDue(s, Date.now() + 25 * HOUR))).toBe(1)
    expect(await soldOf(p.id)).toBe(0)
    expect((await page(`/p/${p.code}`)).text).toContain('Sisa 1 dengan harga flash sale')
    // A late payment counts again, even beyond the quota.
    await ordered(p.code, { expectedTotal: 30000 })
    expect((await act(second.number, 'confirm')).status).toBe(200)
    expect(await soldOf(p.id)).toBe(2)
  })

  it('refuses an order larger than what is left (TC-29)', async () => {
    const p = await product({ flash: sale({ quota: 2 }) })
    const r = await order(p.code, { quantity: 3 })
    expect(r.status).toBe(422)
    expect((await r.json<{ error: string }>()).error).toBe('Kuota flash sale tinggal 2.')
    expect(await soldOf(p.id)).toBe(0)
  })
})

describe('vouchers and caching', () => {
  it('refuses and hides vouchers only while the sale runs (TC-30)', async () => {
    const p = await product({ flash: sale() })
    const v = await call('/api/admin/kios/voucher', { method: 'POST', cookie: admin, body: { name: 'Diskon', code: 'HEMAT10', kind: 'percent', value: 10, shown: true } })
    expect(v.status, await v.clone().text()).toBe(201)
    await v.json<Voucher>()
    const check = () => call('/api/kios/voucher', { method: 'POST', body: { product: p.code, code: 'HEMAT10' } })
    for (const path of [`/p/${p.code}`, `/p/${p.code}/checkout`]) expect((await page(path)).text).not.toContain('HEMAT10')
    expect(await (await check()).json()).toEqual({ error: FLASH_MESSAGES.voucher })
    const r = await order(p.code, { voucher: 'HEMAT10' })
    expect(r.status).toBe(422)
    expect((await r.json<{ error: string }>()).error).toBe(FLASH_MESSAGES.voucher)

    await move(p.id, Date.now() - 2 * HOUR, Date.now() - 1000)
    for (const path of [`/p/${p.code}`, `/p/${p.code}/checkout`]) expect((await page(path)).text).toContain('HEMAT10')
    expect((await check()).status).toBe(200)
    expect((await detail((await ordered(p.code, { voucher: 'HEMAT10', expectedTotal: 45000 })).number)).total).toBe(45000)
  })

  it('never caches a page past the start or end of a sale (TC-31)', async () => {
    const now = 1_000_000
    expect(cacheControlUntil(null, now)).toBe(PUBLIC_CACHE_CONTROL)
    expect(cacheControlUntil(now + 360_000, now)).toBe(PUBLIC_CACHE_CONTROL)
    expect(cacheControlUntil(now + 359_999, now)).toBe('public, max-age=60')
    expect(cacheControlUntil(now + 20_900, now)).toBe('public, max-age=20')
    expect(cacheControlUntil(now + 500, now)).toBe('public, max-age=0')

    const p = await product({ flash: sale() })
    const paths = ['/', `/p/${p.code}`, `/p/${p.code}/checkout`]
    for (const path of paths) expect((await page(path)).cache, path).toBe(PUBLIC_CACHE_CONTROL)
    for (const [startsAt, endsAt] of [[Date.now() - HOUR, Date.now() + 30_000], [Date.now() + 30_000, Date.now() + HOUR]]) {
      await move(p.id, startsAt, endsAt)
      for (const path of paths) {
        const age = /^public, max-age=(\d+)$/.exec((await page(path)).cache ?? '')
        expect(Number(age?.[1]), path).toBeLessThanOrEqual(30)
      }
    }
  })

  it('counts down in hours, with days in front', () => {
    expect(countdownText(2 * HOUR + 14 * MINUTE + 9000)).toBe('02:14:09')
    expect(countdownText(50 * HOUR)).toBe('2 hari 02:00:00')
    expect(countdownText(-5)).toBe('00:00:00')
  })
})

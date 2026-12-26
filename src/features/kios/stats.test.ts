import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { invalidateStorefront, invalidatesStorefront } from './cache'
import type { Block, Editor } from './contract'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { conversion, readHit, readPeriod, type Home, type StatHit, type Stats } from './stat'
import { readStats, recordHit } from './stats'
import { dayOf } from './time'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 8: statistics. TC-21 (daily counts in the store's time zone), and the numbers of Beranda and Statistik.
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => inDb((s) => { const value = fn(s.sql); invalidateStorefront(s.sql); return value })

let admin = ''
let home = 0
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
})

const post = async <T>(path: string, body: unknown) => {
  const r = await call(`/api/admin/kios${path}`, { method: 'POST', cookie: admin, body })
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<T>()
}
const link = (title: string) => post<Block>('/blok', { pageId: home, type: 'link', data: { title, url: 'https://contoh.id/' } })
const product = (changes: Record<string, unknown> = {}) => post<{ product: Product; block: { id: number } }>('/produk',
  { pageId: home, title: 'E-Book', priceType: 'fixed', price: 50000, files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }], askName: 'off', ...changes })
let client = 0
const hit = (kind: string, target: unknown, ip = `198.51.100.${++client % 250}`) => call('/api/kios/hit', { method: 'POST', ip, body: { kind, target } })
const stats = async (query = '') => (await call(`/api/admin/kios/statistik${query}`, { cookie: admin })).json<Stats>()
const beranda = async (query = '') => (await call(`/api/admin/kios/beranda${query}`, { cookie: admin })).json<Home>()
const rows = () => sqlOf((sql) => sql.exec<{ day: string; kind: string; target: number; count: number }>('SELECT day, kind, target, count FROM kios_stats_daily ORDER BY day, kind, target').toArray())
const readHtml = async (path: string) => (await call(path, { headers: { 'Content-Type': 'text/html' } })).text()

/** Writes a paid order straight into the database. */
const sale = (productId: number, at: number, total: number, quantity = 1, status = 'paid') => sqlOf((sql) => {
  const n = sql.exec<{ n: number }>('SELECT count(*) + 1 AS n FROM kios_orders').one().n
  const { id } = sql.exec<{ id: number }>(`INSERT INTO kios_orders (number, secret, email, name, phone, answers, subtotal, discount, voucher_code, unique_code, total, method, status,
    stock_held, paid_at, created_at, updated_at) VALUES (?, ?, 'budi@example.com', '', '', '[]', ?, 0, '', 0, ?, 'transfer', ?, 1, ?, ?, ?) RETURNING id`,
  `KL-261217-${String(n).padStart(4, '0')}`, String(n).padStart(24, '0'), total, total, status, status === 'paid' ? at : null, at, at).one()
  sql.exec('INSERT INTO kios_order_items (order_id, product_id, title, price, quantity) VALUES (?, ?, ?, ?, ?)', id, productId, 'E-Book', total / quantity, quantity)
})

describe('the beacon', () => {
  it('adds views and clicks to one daily row each (TC-21)', async () => {
    const a = await link('A')
    const { product: p } = await product()
    for (const [kind, target] of [['page', home], ['page', home], ['product', p.id], ['block', a.id], ['block', a.id], ['block', a.id]] as const) {
      const r = await hit(kind, target)
      expect(r.status).toBe(204)
      expect(await r.text()).toBe('')
    }
    const day = dayOf(Date.now(), 'Asia/Jakarta')
    expect(await rows()).toEqual([{ day, kind: 'block', target: a.id, count: 3 }, { day, kind: 'page', target: home, count: 2 }, { day, kind: 'product', target: p.id, count: 1 }])
  })

  it('counts the day in the store\'s time zone (TC-21)', async () => {
    // 16:30 UTC: 23:30 in Jakarta, already the next day in Jayapura.
    const at = Date.UTC(2026, 11, 17, 16, 30)
    await sqlOf((sql) => { recordHit(sql, { kind: 'page', target: home }, at) })
    await sqlOf((sql) => { putSetting(sql, 'kios.timezone', 'Asia/Jayapura', null); recordHit(sql, { kind: 'page', target: home }, at) })
    expect((await rows()).map((r) => r.day)).toEqual(['2026-12-17', '2026-12-18'])
    const read = await sqlOf((sql) => readStats(sql, 7, null, at)!)
    expect(read.days.map((d) => d.day)).toEqual(['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
    expect(read.totals.views).toBe(2)
  })

  it('writes one row per hit, and none for what does not show', async () => {
    const a = await link('A')
    const write = (h: StatHit) => sqlOf((sql) => recordHit(sql, h))
    expect([await write({ kind: 'page', target: home }), await write({ kind: 'page', target: home })]).toEqual([1, 1])
    expect(await write({ kind: 'page', target: 999 })).toBe(0)
    expect(await write({ kind: 'product', target: 999 })).toBe(0)
    await sqlOf((sql) => { sql.exec('UPDATE kios_blocks SET visible = 0 WHERE id = ?', a.id) })
    expect(await write({ kind: 'block', target: a.id })).toBe(0)
    expect((await hit('block', 999)).status).toBe(204)
  })

  it('refuses malformed and cross-site hits, and stops counting a client after 60 a minute', async () => {
    expect((await hit('order', 1)).status).toBe(400)
    expect((await hit('page', '1')).status).toBe(400)
    expect((await call('/api/kios/hit', { method: 'POST', body: { kind: 'page', target: home }, headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await hit('page', home, '203.0.113.77')).status)
    expect(statuses.filter((s) => s === 204)).toHaveLength(60)
    expect(statuses.at(-1)).toBe(429)
    expect((await rows())[0].count).toBe(60)
  })

  it('never clears the cached storefront', () => {
    expect(invalidatesStorefront('kiosRecordHit')).toBe(false)
  })

  it('is on the storefront and product pages, with each block marked', async () => {
    const a = await link('A')
    const { product: p } = await product()
    forgetStorefront()
    const page = await readHtml('/')
    expect(page).toContain(`data-block="${a.id}"`)
    expect(page).toContain(`data-kind="page" data-target="${home}"`)
    expect(await readHtml(`/p/${p.code}`)).toContain(`data-kind="product" data-target="${p.id}"`)
    expect(await readHtml(`/p/${p.code}/checkout`)).not.toContain('/api/kios/hit')
  })
})

describe('Statistik', () => {
  it('sums views, clicks per block, and sales per product over the period', async () => {
    const a = await link('A'), b = await link('B'), gone = await link('C')
    const { product: p } = await product()
    const now = Date.now(), day = 86_400_000
    await sqlOf((sql) => {
      const add = (kind: StatHit['kind'], target: number, n: number, at = now) => { for (let i = 0; i < n; i++) recordHit(sql, { kind, target }, at) }
      add('page', home, 5); add('product', p.id, 4); add('block', a.id, 1); add('block', b.id, 3); add('block', gone.id, 2)
      add('page', home, 7, now - 10 * day)
    })
    await sale(p.id, now, 100000, 2)
    await sale(p.id, now - 10 * day, 50000)
    await sale(p.id, now, 50000, 1, 'pending')
    expect((await call(`/api/admin/kios/blok/${gone.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)

    const week = await stats()
    expect(week.days).toHaveLength(7)
    expect(week.days.at(-1)).toEqual({ day: dayOf(now, 'Asia/Jakarta'), views: 9, clicks: 6 })
    expect(week.totals).toEqual({ views: 9, clicks: 6, orders: 1, sold: 2, revenue: 100000 })
    expect(week.blocks).toEqual([{ id: b.id, type: 'link', name: 'B', clicks: 3 }, { id: a.id, type: 'link', name: 'A', clicks: 1 }])
    expect(week.deletedClicks).toBe(2)
    expect(week.products).toEqual([{ id: p.id, title: 'E-Book', deleted: false, views: 4, orders: 1, sold: 2, amount: 100000 }])
    expect((await stats('?hari=30')).totals).toEqual({ views: 16, clicks: 6, orders: 2, sold: 3, revenue: 150000 })
    expect((await stats('?hari=90')).days).toHaveLength(90)
  })

  it('shows one block, with its product\'s views and sales', async () => {
    const a = await link('A')
    const { product: p, block } = await product()
    const { product: other } = await product({ title: 'Lain' })
    for (const [kind, target] of [['page', home], ['block', a.id], ['block', block.id], ['block', block.id], ['product', p.id], ['product', other.id]] as const) await hit(kind, target)
    await sale(p.id, Date.now(), 50000)
    await sale(other.id, Date.now(), 70000)
    const one = await stats(`?blok=${block.id}`)
    expect(one).toMatchObject({ block: { id: block.id, type: 'product', name: 'E-Book' }, totals: { views: 1, clicks: 2, orders: 1, revenue: 50000 }, blocks: [] })
    expect(one.products.map((x) => x.id)).toEqual([p.id])
    expect(await stats(`?blok=${a.id}`)).toMatchObject({ block: { name: 'A' }, totals: { views: 0, clicks: 1, orders: 0, revenue: 0 }, products: [] })
    expect((await call('/api/admin/kios/statistik?blok=999', { cookie: admin })).status).toBe(404)
    expect((await call('/api/admin/kios/statistik?blok=x', { cookie: admin })).status).toBe(400)
  })

  it('keeps a deleted product while the period holds its numbers', async () => {
    const { product: p, block } = await product()
    const { block: quiet } = await product({ title: 'Sepi' })
    await hit('product', p.id)
    for (const id of [block.id, quiet.id]) await call(`/api/admin/kios/blok/${id}`, { method: 'DELETE', cookie: admin })
    expect((await stats()).products).toMatchObject([{ id: p.id, deleted: true, views: 1 }])
  })

  it('is for admins only', async () => {
    const member = await accountSession(admin)
    for (const path of ['statistik', 'beranda']) {
      expect((await call(`/api/admin/kios/${path}`)).status).toBe(401)
      expect((await call(`/api/admin/kios/${path}`, { cookie: member })).status).toBe(403)
    }
  })
})

describe('Beranda', () => {
  it('shows the totals, waiting transfers, and the setup checklist', async () => {
    expect(await beranda()).toEqual({ totals: { views: 0, clicks: 0, orders: 0, sold: 0, revenue: 0 }, waiting: 0, setup: { mail: false, payment: false, product: false }, mail: null, unsent: { count: 0, orders: [] }, notices: false })
    const { product: p } = await product()
    await sqlOf((sql) => {
      for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(sql, key, value, null)
      sql.exec("INSERT INTO kios_bank_accounts (position, bank, name, number) VALUES (0, 'BCA', 'Dina', '123')")
    })
    await hit('page', home)
    await sale(p.id, Date.now(), 50000)
    await sale(p.id, Date.now(), 50000, 1, 'reported')
    expect(await beranda('?hari=30')).toEqual({ totals: { views: 1, clicks: 0, orders: 1, sold: 1, revenue: 50000 }, waiting: 1, setup: { mail: true, payment: true, product: true }, mail: null, unsent: { count: 0, orders: [] }, notices: false })
  })
})

describe('rules', () => {
  it('reads a hit, a period, and a conversion', () => {
    expect(readHit({ kind: 'page', target: 1, ip: 'x' })).toEqual({ kind: 'page', target: 1 })
    for (const bad of [null, {}, { kind: 'page', target: 0 }, { kind: 'page', target: 1.5 }]) expect(readHit(bad)).toBeNull()
    expect([readPeriod('30'), readPeriod('31'), readPeriod(null)]).toEqual([30, 7, 7])
    expect([conversion({ orders: 1, views: 8 }), conversion({ orders: 1, views: 0 })]).toEqual(['12,5%', '-'])
  })
})

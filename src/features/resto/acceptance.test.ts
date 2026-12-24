import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { call, ORIGIN } from '../../../tests/helpers'
import { api, inMain, member, rivalCompany } from './test-helpers'
import { addItem, base, bill, co, getBill, make, newBill, setStatus, tea, world, type World } from './test-world'

// Acceptance sweeps that cut across features: every restaurant route is closed without a session and without restaurant
// access (AC-15, AC-02), a user of one outlet reaches nothing of another (AC-02), and one shared product keeps outlets
// apart (AC-01). The per-feature criteria live in the other *.test.ts files of this plugin (see the table in docs/resto/PLAN.md).

// Every route file of the restaurant API, as source text: enough to know its URL and which methods it exports.
const files = import.meta.glob('./routes/api/resto/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const METHODS = ['GET', 'POST', 'PUT', 'DELETE'] as const

function routes(w: World) {
  const values: Record<string, number> = { outletId: w.a, companyId: w.companyId }
  return Object.entries(files).flatMap(([file, source]) => {
    const path = '/api/resto/' + file.split('/api/resto/')[1].replace(/\.ts$/, '').replace(/\/index$/, '').replace(/\[(\w+)\]/g, (_, name: string) => String(values[name] ?? 1))
    const isUpload = /export const upload\b/.test(source)
    return METHODS.filter(method => new RegExp(`export const ${method}\\b`).test(source)).map(method => ({ method, path, isUpload }))
  })
}

function send(path: string, method: (typeof METHODS)[number], isUpload: boolean, cookie?: string) {
  if (isUpload && method !== 'GET' && method !== 'DELETE') {
    const headers: Record<string, string> = { Origin: ORIGIN }
    if (cookie) headers.Cookie = cookie
    return exports.default.fetch(new Request(ORIGIN + path, { method, headers, body: new FormData() }))
  }
  return call(path, { method, cookie, body: method === 'GET' || method === 'DELETE' ? undefined : {} })
}

describe('every restaurant route is closed (AC-15, AC-02)', () => {
  it('finds the routes it is supposed to sweep', async () => {
    const w = await world()
    const list = routes(w)
    expect(list.length).toBeGreaterThan(50)
    expect(list.map(r => `${r.method} ${r.path}`)).toEqual(expect.arrayContaining([`POST ${base(w.a)}/bills/1/settle`, `GET ${base(w.a)}/live`, `GET /api/resto/me`, `POST ${base(w.a)}/tables/1/release`]))
  })

  it('answers 401 to every route without a session', async () => {
    const w = await world()
    const open = []
    for (const { method, path, isUpload } of routes(w)) {
      const status = (await send(path, method, isUpload)).status
      if (status !== 401) open.push(`${method} ${path} -> ${status}`)
    }
    expect(open).toEqual([])
  }, 60_000)

  it('gives no success and no crash to a starter admin without membership or to the admin of another company', async () => {
    const w = await world()
    const rival = await rivalCompany(w.admin)
    const leaks: string[] = []
    for (const cookie of [w.admin, rival.cookie]) {
      for (const { method, path, isUpload } of routes(w)) {
        if (path === '/api/resto/me') continue // lists only the caller's own companies, which is none of ours
        const status = (await send(path, method, isUpload, cookie)).status
        if (status < 400 || status >= 500) leaks.push(`${method} ${path} -> ${status}`)
      }
    }
    expect(leaks).toEqual([])
  }, 120_000)

  it('keeps company creation to starter administrators, even for a company admin', async () => {
    const w = await world()
    expect((await call('/api/admin/resto/companies', { method: 'POST', body: { name: 'X', adminUsername: 'boss' } })).status).toBe(401)
    expect((await call('/api/admin/resto/companies', { method: 'POST', cookie: w.boss.cookie, body: { name: 'X', adminUsername: 'boss' } })).status).toBe(403)
    const fresh = await member(w.admin, 'fresh') // a freshly signed-up account, even when no company exists elsewhere
    expect((await call('/api/admin/resto/companies', { method: 'POST', cookie: fresh.cookie, body: { name: 'X', adminUsername: 'fresh' } })).status).toBe(403)
  })
})

describe('a user of outlet A reaches nothing of outlet B (AC-02)', () => {
  it('answers 404 to reads and writes on bills, tables, menu, stations, queues, receipts, and reports of B, with real ids', async () => {
    const w = await world()
    await api(`${base(w.b)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 12000, published: true, skipKitchen: true })
    const tb = await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/tables`, { label: 'TB' })
    const station = await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/stations`, { name: 'Dapur B' })
    const b1 = (await newBill(w, w.boss.cookie, { tableId: tb.id }, w.b)).body.bill
    await addItem(w, b1.id, { productId: w.rice, qty: 1 }, w.boss.cookie, w.b)
    await addItem(w, b1.id, { productId: w.rice, qty: 2 }, w.boss.cookie, w.b)
    expect((await api(`${base(w.a)}/bills/${b1.id}`, w.boss.cookie)).status).toBe(404) // asked at outlet A, B's bill does not exist
    const bBill = (await api<{ bill: { items: { id: number }[] } }>(`${base(w.b)}/bills/${b1.id}`, w.boss.cookie)).body.bill
    expect((await api(`${base(w.b)}/bills/${b1.id}/settle`, w.boss.cookie, 'POST', { key: 'accept-key-0001', payments: [{ method: 'CASH', amount: 36000 }] })).status).toBe(201)
    const item = bBill.items[0].id
    const probes: [string, string, unknown?][] = [
      ['GET', `${base(w.b)}`], ['GET', `${base(w.b)}/bills`], ['POST', `${base(w.b)}/bills`, { key: 'accept-key-0002', serviceType: 'TAKEAWAY', serviceMode: 'POSTPAID' }],
      ['GET', `${base(w.b)}/bills/${b1.id}`], ['PUT', `${base(w.b)}/bills/${b1.id}`, { notes: 'x' }], ['POST', `${base(w.b)}/bills/${b1.id}/cancel`, {}],
      ['POST', `${base(w.b)}/bills/${b1.id}/items`, { productId: w.rice, qty: 1 }], ['PUT', `${base(w.b)}/bills/${b1.id}/items/${item}`, { fromQty: 1, qty: 2 }],
      ['POST', `${base(w.b)}/bills/${b1.id}/items/${item}/cancel`, {}], ['POST', `${base(w.b)}/bills/${b1.id}/submit`, {}],
      ['POST', `${base(w.b)}/bills/${b1.id}/split`, { key: 'accept-key-0003', itemIds: [item] }], ['POST', `${base(w.b)}/bills/${b1.id}/settle`, { key: 'accept-key-0004', payments: [] }],
      ['GET', `${base(w.b)}/bills/${b1.id}/receipt`], ['POST', `${base(w.b)}/bills/${b1.id}/close`, {}], ['POST', `${base(w.b)}/items/${item}/status`, { from: 'READY', to: 'DELIVERED' }],
      ['GET', `${base(w.b)}/queue`], ['GET', `${base(w.b)}/ready`], ['GET', `${base(w.b)}/tables`], ['GET', `${base(w.b)}/tables/occupied`], ['POST', `${base(w.b)}/tables/${tb.id}/release`, {}],
      ['PUT', `${base(w.b)}/tables/${tb.id}`, { label: 'Z' }], ['POST', `${base(w.b)}/tables`, { label: 'Z9' }], ['GET', `${base(w.b)}/stations`], ['PUT', `${base(w.b)}/stations/${station.id}`, { name: 'Z' }],
      ['GET', `${base(w.b)}/staff`], ['PUT', `${base(w.b)}/menu/${w.rice}`, { price: 1 }], ['GET', `${base(w.b)}/menu`], ['GET', `${base(w.b)}/modifiers`], ['PUT', `${base(w.b)}/receipt`, { header: 'x' }],
      ['GET', `${base(w.b)}/reports?from=2026-01-01&to=2026-12-31`], ['GET', `${base(w.b)}/audit`],
    ]
    const before = await inMain(sql => ({ bills: sql.exec('SELECT 1 FROM resto_bills').toArray().length, items: sql.exec('SELECT qty FROM resto_bill_items ORDER BY id').toArray().map(r => r.qty), audit: sql.exec('SELECT 1 FROM resto_audit').toArray().length }))
    for (const who of [w.staff.cashier, w.staff.supervisor, w.staff.waiter, w.staff.kitchen]) {
      for (const [method, path, body] of probes) {
        const status = (await api(path, who.cookie, method, body)).status
        expect([who === w.staff.cashier ? 'cashier' : 'other', method, path, status]).toEqual([who === w.staff.cashier ? 'cashier' : 'other', method, path, 404])
      }
    }
    expect(await inMain(sql => ({ bills: sql.exec('SELECT 1 FROM resto_bills').toArray().length, items: sql.exec('SELECT qty FROM resto_bill_items ORDER BY id').toArray().map(r => r.qty), audit: sql.exec('SELECT 1 FROM resto_audit').toArray().length }))).toEqual(before)
  }, 120_000)

  it('rejects references to another outlet or company in a body, without writing', async () => {
    const w = await world()
    const rival = await rivalCompany(w.admin)
    const foreignStation = await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/stations`, { name: 'Dapur B' })
    const foreignTable = await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/tables`, { label: 'TB' })
    const foreignProduct = await make<{ id: number }>(rival.cookie, `/api/resto/companies/${rival.companyId}/products`, { name: 'Produk Saingan' })
    const before = await inMain(sql => ({ menu: sql.exec('SELECT 1 FROM resto_menu_items').toArray().length, bills: sql.exec('SELECT 1 FROM resto_bills').toArray().length, items: sql.exec('SELECT 1 FROM resto_bill_items').toArray().length }))
    expect((await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { price: 1000, published: true, stationId: foreignStation.id })).status).toBeGreaterThanOrEqual(400)
    expect((await api(`${base(w.a)}/menu/${foreignProduct.id}`, w.boss.cookie, 'PUT', { price: 1000, skipKitchen: true })).status).toBe(404)
    expect((await newBill(w, w.staff.cashier.cookie, { tableId: foreignTable.id })).status).toBe(404)
    const own = await bill(w)
    expect((await addItem(w, own.id, { productId: foreignProduct.id, qty: 1 })).status).toBe(404)
    expect((await api(`${base(w.a)}/bills/${own.id}`, w.staff.cashier.cookie, 'PUT', { tableId: foreignTable.id })).status).toBe(404)
    expect(await inMain(sql => ({ menu: sql.exec('SELECT 1 FROM resto_menu_items').toArray().length, bills: sql.exec('SELECT 1 FROM resto_bills').toArray().length, items: sql.exec('SELECT 1 FROM resto_bill_items').toArray().length }))).toEqual({ ...before, bills: before.bills + 1 })
  })
})

describe('one shared product at two outlets (AC-01)', () => {
  it('orders with each outlet\'s own price and station, and later edits at A change neither B nor lines already sold', async () => {
    const w = await world()
    const barB = await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/stations`, { name: 'Bar B' })
    await api(`${base(w.b)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { price: 9500, published: true, stationId: barB.id })
    await api(`${base(w.b)}/modifiers/${w.gula}`, w.boss.cookie, 'PUT', { price: 0 })
    const atA = await bill(w)
    const atB = (await newBill(w, w.boss.cookie, {}, w.b)).body.bill
    const lineA = (await addItem(w, atA.id, tea(w))).body.bill.items[0]
    const lineB = (await addItem(w, atB.id, tea(w), w.boss.cookie, w.b)).body.bill.items[0]
    expect([lineA.unitPrice, lineA.stationName]).toEqual([8000, 'Bar'])
    expect([lineB.unitPrice, lineB.stationName]).toEqual([9500, 'Bar B'])
    await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { price: 20000 })
    await api(co(w, `products/${w.tea}`), w.boss.cookie, 'PUT', { name: 'Teh Premium' })
    expect((await getBill(w, atA.id)).items[0]).toMatchObject({ unitPrice: 8000, name: 'Es Teh', stationName: 'Bar' }) // a sold line is a snapshot
    const menuB = await api<{ products: { name: string; entry: { price: number } | null }[] }>(`${base(w.b)}/menu`, w.boss.cookie)
    expect(menuB.body.products.find(p => p.name === 'Teh Premium')!.entry!.price).toBe(9500) // B keeps its own price
    const next = await bill(w, {}, w.staff.cashier.cookie)
    expect((await addItem(w, next.id, tea(w))).body.bill.items[0]).toMatchObject({ unitPrice: 20000, name: 'Teh Premium' })
    await setStatus('resto_bills', atB.id, 'OPEN')
    expect((await api<{ bill: { items: { unitPrice: number }[] } }>(`${base(w.b)}/bills/${atB.id}`, w.boss.cookie)).body.bill.items[0].unitPrice).toBe(9500)
  })
})

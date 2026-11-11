import { describe, expect, it } from 'vitest'
import { createBill } from '@/features/resto/bills'
import { api, inMain, inStorage, member, rivalCompany, setupCompany } from './resto-helpers'

type World = Awaited<ReturnType<typeof setupCompany>> & { bar: number; tea: number; rice: number; gula: number; boba: number }
type Item = { id: number; productId: number; name: string; unitPrice: number; qty: number; note: string; stationId: number | null; stationName: string | null; skipKitchen: boolean; status: string; statusReason: string | null; modifiers: { modifierId: number; name: string; price: number }[]; lineTotal: number }
type Bill = { id: number; number: string; businessDate: string; status: string; serviceType: string; serviceMode: string; tableId: number | null; tableLabel: string | null; customerName: string; notes: string; total: number; itemCount: number; items: Item[]; canceledAt: string | null; cancelReason: string | null; closedAt: string | null }

const base = (outletId: number) => `/api/resto/outlets/${outletId}`
const co = (w: World, tail: string) => `/api/resto/companies/${w.companyId}/${tail}`
let counter = 0
const key = () => `key-${String(++counter).padStart(8, '0')}`
const audit = () => inMain(sql => sql.exec<{ action: string; entity: string; entity_id: string | null; outlet_id: number | null; detail: string | null; reason: string | null }>('SELECT action, entity, entity_id, outlet_id, detail, reason FROM resto_audit ORDER BY id').toArray())
const actions = async () => (await audit()).map(r => r.action)

async function make<T>(cookie: string, url: string, body: unknown): Promise<T> {
  const result = await api<Record<string, T>>(url, cookie, 'POST', body)
  if (result.status !== 201) throw new Error(`POST ${url}: ${result.status} ${JSON.stringify(result.body)}`)
  return Object.values(result.body)[0]
}

/** Outlet A sells Es Teh (Bar, 8000; Gula required at 0, Boba optional at 3000) and Nasi (skip-kitchen, 15000). */
async function world(): Promise<World> {
  const w = await setupCompany()
  const bar = (await make<{ id: number }>(w.boss.cookie, `${base(w.a)}/stations`, { name: 'Bar' })).id
  const tea = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'products'), { name: 'Es Teh' })).id
  const rice = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'products'), { name: 'Nasi' })).id
  const gula = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'modifiers'), { name: 'Gula' })).id
  const boba = (await make<{ id: number }>(w.boss.cookie, co(w as World, 'modifiers'), { name: 'Boba' })).id
  await api(co(w as World, `products/${tea}/modifiers`), w.boss.cookie, 'PUT', { modifiers: [{ modifierId: gula, required: true, isDefault: true }, { modifierId: boba }] })
  await api(`${base(w.a)}/menu/${tea}`, w.boss.cookie, 'PUT', { price: 8000, published: true, stationId: bar })
  await api(`${base(w.a)}/menu/${rice}`, w.boss.cookie, 'PUT', { price: 15000, published: true, skipKitchen: true })
  await api(`${base(w.a)}/modifiers/${gula}`, w.boss.cookie, 'PUT', { price: 0 })
  await api(`${base(w.a)}/modifiers/${boba}`, w.boss.cookie, 'PUT', { price: 3000 })
  return { ...w, bar, tea, rice, gula, boba }
}

const newBill = (w: World, cookie = w.staff.cashier.cookie, body: Record<string, unknown> = {}, outletId = w.a) =>
  api<{ bill: Bill }>(`${base(outletId)}/bills`, cookie, 'POST', { key: key(), serviceType: 'DINE_IN', serviceMode: 'POSTPAID', ...body })
async function bill(w: World, body: Record<string, unknown> = {}, cookie = w.staff.cashier.cookie) {
  const result = await newBill(w, cookie, body)
  if (result.status !== 201) throw new Error(`new bill: ${result.status} ${JSON.stringify(result.body)}`)
  return result.body.bill
}
const addItem = (w: World, billId: number, body: unknown, cookie = w.staff.cashier.cookie, outletId = w.a) => api<{ bill: Bill }>(`${base(outletId)}/bills/${billId}/items`, cookie, 'POST', body)
const tea = (w: World, extra: Record<string, unknown> = {}) => ({ productId: w.tea, qty: 1, modifierIds: [w.gula], ...extra })
const getBill = async (w: World, billId: number, cookie = w.boss.cookie) => (await api<{ bill: Bill }>(`${base(w.a)}/bills/${billId}`, cookie)).body.bill
const setStatus = (table: 'resto_bills' | 'resto_bill_items', id: number, status: string) => inMain(sql => { sql.exec(`UPDATE ${table} SET status = ? WHERE id = ?`, status, id) })
const table = (w: World, label: string, outletId = w.a) => make<{ id: number }>(w.boss.cookie, `${base(outletId)}/tables`, { label })

describe('creating a bill', () => {
  it('numbers it OUTLET-YYYYMMDD-NNNN with a per-outlet daily sequence, and records who and what', async () => {
    const w = await world()
    const first = await bill(w, { customerName: 'Budi', notes: 'dekat jendela' })
    expect(first).toMatchObject({ status: 'OPEN', serviceType: 'DINE_IN', serviceMode: 'POSTPAID', customerName: 'Budi', notes: 'dekat jendela', tableId: null, total: 0, itemCount: 0, items: [] })
    expect(first.number).toMatch(/^AAA-\d{8}-0001$/)
    expect(first.businessDate.replaceAll('-', '')).toBe(first.number.split('-')[1])
    expect((await bill(w, { serviceType: 'TAKEAWAY', serviceMode: 'PREPAID' })).number).toMatch(/^AAA-\d{8}-0002$/)
    expect((await bill(w, {}, w.boss.cookie)).number).toMatch(/-0003$/)
    const other = await newBill(w, w.boss.cookie, {}, w.b)
    expect(other.body.bill.number).toMatch(/^BBB-\d{8}-0001$/) // sequences are per outlet
    expect(await actions()).toContain('bill.create')
  })

  it('is idempotent per operation key: a retry returns the same bill, a different request with the same key conflicts', async () => {
    const w = await world()
    const k = key()
    const body = { key: k, serviceType: 'DINE_IN', serviceMode: 'PREPAID', customerName: 'Ani' }
    const first = await api<{ bill: Bill }>(`${base(w.a)}/bills`, w.staff.cashier.cookie, 'POST', body)
    const retry = await api<{ bill: Bill }>(`${base(w.a)}/bills`, w.staff.cashier.cookie, 'POST', body)
    expect(first.status).toBe(201)
    expect(retry.status).toBe(200)
    expect(retry.body.bill.id).toBe(first.body.bill.id)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_bills').toArray().length)).toBe(1)
    expect((await api(`${base(w.a)}/bills`, w.staff.cashier.cookie, 'POST', { ...body, customerName: 'Other' })).status).toBe(409)
    expect((await api(`${base(w.a)}/bills`, w.staff.cashier.cookie, 'POST', { ...body, serviceMode: 'POSTPAID' })).status).toBe(409)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_bills').toArray().length)).toBe(1)
  })

  it('gives parallel requests distinct, gap-free numbers', async () => {
    const w = await world()
    const results = await Promise.all(Array.from({ length: 12 }, () => newBill(w)))
    expect(results.every(r => r.status === 201)).toBe(true)
    const seqs = results.map(r => Number(r.body.bill.number.split('-')[2])).sort((a, b) => a - b)
    expect(seqs).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    expect(new Set(results.map(r => r.body.bill.number)).size).toBe(12)
  })

  it('resets the daily sequence at the outlet-local midnight, not at UTC midnight', async () => {
    const w = await world()
    const at = (iso: string, outletId = w.a) => inStorage(storage => createBill(storage, outletId === w.a ? w.staff.cashier.id : w.boss.id, outletId, { key: key(), serviceType: 'DINE_IN', serviceMode: 'POSTPAID' }, new Date(iso))) as Promise<{ bill: Bill }>
    // Asia/Jakarta is UTC+7: 16:30Z is 23:30 on the 12th, 17:30Z is 00:30 on the 13th.
    expect((await at('2026-11-12T16:30:00Z')).bill.number).toBe('AAA-20261112-0001')
    expect((await at('2026-11-12T16:59:59Z')).bill.number).toBe('AAA-20261112-0002')
    expect((await at('2026-11-12T17:00:00Z')).bill.number).toBe('AAA-20261113-0001')
    expect((await at('2026-11-13T05:00:00Z')).bill.number).toBe('AAA-20261113-0002')
    // Asia/Makassar is UTC+8, so the same instant is already the next day there.
    await api(co(w, `outlets/${w.b}`), w.boss.cookie, 'PUT', { timezone: 'Asia/Makassar' })
    expect((await at('2026-11-12T16:30:00Z', w.b)).bill.number).toBe('BBB-20261113-0001')
  })

  it('validates the body and the table, and refuses a takeaway at a table', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const tb = await table(w, 'TB', w.b)
    const off = await table(w, 'T9')
    await api(`${base(w.a)}/tables/${off.id}`, w.boss.cookie, 'PUT', { active: false })
    for (const bad of [{ key: 'short' }, { key: 'has spaces here' }, { serviceType: 'DELIVERY' }, { serviceMode: 'LATER' }, { customerName: 'x'.repeat(101) }, { notes: 'x'.repeat(301) }, { tableId: 0 }, { tableId: 'abc' }, { extra: 1 }, { serviceType: 'TAKEAWAY', tableId: t1.id }]) {
      expect((await newBill(w, w.staff.cashier.cookie, bad)).status).toBe(400)
    }
    expect((await api(`${base(w.a)}/bills`, w.staff.cashier.cookie, 'POST', { serviceType: 'DINE_IN', serviceMode: 'POSTPAID' })).status).toBe(400) // no key
    expect((await bill(w, { tableId: t1.id })).tableId).toBe(t1.id)
    expect((await newBill(w, w.staff.cashier.cookie, { tableId: tb.id })).status).toBe(404) // table of another outlet
    expect((await newBill(w, w.staff.cashier.cookie, { tableId: 9999 })).status).toBe(404)
    expect((await newBill(w, w.staff.cashier.cookie, { tableId: off.id })).status).toBe(409) // archived table
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_bills').toArray().length)).toBe(1)
  })

  it('refuses an archived outlet', async () => {
    const w = await world()
    await api(co(w, `outlets/${w.a}`), w.boss.cookie, 'PUT', { active: false })
    expect((await newBill(w)).status).toBe(409)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_bills').toArray().length)).toBe(0)
  })

  it('is for cashiers, supervisors, and admins of the outlet only', async () => {
    const w = await world()
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await newBill(w, who.cookie)).status).toBe(403)
    const cashB = await member(w.admin, 'cashB')
    await api(co(w, 'members'), w.boss.cookie, 'POST', { username: 'cashB' })
    await api(co(w, `members/${cashB.id}/outlets/${w.b}`), w.boss.cookie, 'PUT', { role: 'cashier' })
    expect((await newBill(w, cashB.cookie)).status).toBe(404) // cashier of B at A
    expect((await newBill(w, cashB.cookie, {}, w.b)).status).toBe(201)
    expect((await newBill(w, w.admin)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await newBill(w, rival.cookie)).status).toBe(404)
    expect((await newBill(w, w.staff.supervisor.cookie)).status).toBe(201)
    expect((await newBill(w, w.boss.cookie)).status).toBe(201)
  })
})

describe('reading bills', () => {
  it('lists the unclosed, non-canceled bills with totals, and returns one bill with its items', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const open = await bill(w, { tableId: t1.id })
    const gone = await bill(w)
    await api(`${base(w.a)}/bills/${gone.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'salah' })
    await addItem(w, open.id, tea(w, { qty: 2 }))
    const closed = await bill(w)
    await inMain(sql => { sql.exec("UPDATE resto_bills SET status = 'PAID', closed_at = '2026-01-01T00:00:00Z', closed_by = 1 WHERE id = ?", closed.id) })
    const list = await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)
    expect(list.body.bills.map(b => [b.id, b.tableLabel, b.total, b.itemCount])).toEqual([[open.id, 'T1', 16000, 1]])
    const one = await getBill(w, open.id, w.staff.cashier.cookie)
    expect(one.items).toHaveLength(1)
    expect(one.items[0]).toMatchObject({ name: 'Es Teh', unitPrice: 8000, qty: 2, lineTotal: 16000 })
  })

  it('hides bills of other outlets, companies, and unauthorized roles', async () => {
    const w = await world()
    const mine = await bill(w)
    const other = (await newBill(w, w.boss.cookie, {}, w.b)).body.bill
    expect((await api(`${base(w.a)}/bills/${other.id}`, w.staff.cashier.cookie)).status).toBe(404) // B's bill through A's URL
    expect((await api(`${base(w.b)}/bills/${mine.id}`, w.boss.cookie)).status).toBe(404) // A's bill through B's URL
    expect((await api(`${base(w.a)}/bills/9999`, w.staff.cashier.cookie)).status).toBe(404)
    expect((await api(`${base(w.a)}/bills/abc`, w.staff.cashier.cookie)).status).toBe(400)
    for (const who of [w.staff.waiter, w.staff.kitchen]) {
      expect((await api(`${base(w.a)}/bills`, who.cookie)).status).toBe(403)
      expect((await api(`${base(w.a)}/bills/${mine.id}`, who.cookie)).status).toBe(403)
    }
    expect((await api(`${base(w.a)}/bills`, w.admin)).status).toBe(404)
    expect((await api<{ bills: Bill[] }>(`${base(w.b)}/bills`, w.boss.cookie)).body.bills.map(b => b.id)).toEqual([other.id])
  })
})

describe('adding items', () => {
  it('snapshots name, price, routing, and modifiers, and totals (price + modifiers) x quantity', async () => {
    const w = await world()
    const b = await bill(w)
    const result = await addItem(w, b.id, tea(w, { qty: 2, note: 'tanpa es', modifierIds: [w.gula, w.boba] }))
    expect(result.status).toBe(201)
    expect(result.body.bill.total).toBe(22000)
    expect(result.body.bill.items[0]).toMatchObject({
      name: 'Es Teh', unitPrice: 8000, qty: 2, note: 'tanpa es', status: 'ADDED', stationId: w.bar, stationName: 'Bar', skipKitchen: false, lineTotal: 22000,
      modifiers: [{ modifierId: w.gula, name: 'Gula', price: 0 }, { modifierId: w.boba, name: 'Boba', price: 3000 }],
    })
    const rice = await addItem(w, b.id, { productId: w.rice, qty: 1 })
    expect(rice.body.bill.items[1]).toMatchObject({ name: 'Nasi', stationId: null, stationName: null, skipKitchen: true, lineTotal: 15000 })
    expect(rice.body.bill.total).toBe(37000)
  })

  it('keeps old lines unchanged when the menu, names, or modifier prices change later', async () => {
    const w = await world()
    const b = await bill(w)
    await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))
    await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { price: 20000, stationId: null, skipKitchen: true })
    await api(co(w, `products/${w.tea}`), w.boss.cookie, 'PUT', { name: 'Teh Premium' })
    await api(`${base(w.a)}/modifiers/${w.boba}`, w.boss.cookie, 'PUT', { price: 9000 })
    await api(co(w, `modifiers/${w.boba}`), w.boss.cookie, 'PUT', { name: 'Mutiara' })
    await api(`${base(w.a)}/stations/${w.bar}`, w.boss.cookie, 'PUT', { name: 'Minuman' })
    const after = await getBill(w, b.id)
    expect(after.total).toBe(11000)
    expect(after.items[0]).toMatchObject({ name: 'Es Teh', unitPrice: 8000, stationName: 'Bar', skipKitchen: false, modifiers: [{ name: 'Gula', price: 0 }, { name: 'Boba', price: 3000 }] })
    const fresh = await addItem(w, b.id, tea(w))
    expect(fresh.body.bill.items[1]).toMatchObject({ name: 'Teh Premium', unitPrice: 20000, skipKitchen: true })
  })

  it('refuses products that are not orderable at this outlet, without writing', async () => {
    const w = await world()
    const b = await bill(w)
    const draft = (await make<{ id: number }>(w.boss.cookie, co(w, 'products'), { name: 'Draft' })).id
    await api(`${base(w.a)}/menu/${draft}`, w.boss.cookie, 'PUT', { price: 1000 })
    const rival = await rivalCompany(w.admin)
    const alien = (await make<{ id: number }>(rival.cookie, `/api/resto/companies/${rival.companyId}/products`, { name: 'Alien' })).id
    expect((await addItem(w, b.id, { productId: draft, qty: 1 })).status).toBe(409) // not published
    expect((await addItem(w, b.id, { productId: alien, qty: 1 })).status).toBe(404) // another company's product
    expect((await addItem(w, b.id, { productId: 9999, qty: 1 })).status).toBe(404)
    const unlisted = (await make<{ id: number }>(w.boss.cookie, co(w, 'products'), { name: 'Unlisted' })).id
    expect((await addItem(w, b.id, { productId: unlisted, qty: 1 })).status).toBe(409) // no menu entry at this outlet
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { available: false })
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1 })).status).toBe(409) // out of stock
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { available: true })
    await api(co(w, `products/${w.rice}`), w.boss.cookie, 'PUT', { active: false })
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1 })).status).toBe(409) // archived product
    expect((await getBill(w, b.id)).items).toEqual([])
  })

  it('validates modifiers: assigned, offered here, available, not duplicated, required present', async () => {
    const w = await world()
    const b = await bill(w)
    const extra = (await make<{ id: number }>(w.boss.cookie, co(w, 'modifiers'), { name: 'Keju' })).id // exists but not assigned to Es Teh
    expect((await addItem(w, b.id, { productId: w.tea, qty: 1, modifierIds: [] })).status).toBe(400) // Gula is required
    expect((await addItem(w, b.id, tea(w, { modifierIds: [w.gula, extra] }))).status).toBe(400) // not assigned
    expect((await addItem(w, b.id, tea(w, { modifierIds: [w.gula, 9999] }))).status).toBe(400)
    expect((await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.gula] }))).status).toBe(400) // duplicate
    await api(`${base(w.a)}/modifiers/${w.boba}`, w.boss.cookie, 'PUT', { available: false })
    expect((await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))).status).toBe(409) // out of stock
    await api(`${base(w.a)}/modifiers/${w.boba}`, w.boss.cookie, 'PUT', { available: true })
    await api(co(w, `modifiers/${w.boba}`), w.boss.cookie, 'PUT', { active: false })
    expect((await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))).status).toBe(409) // archived
    await api(`${base(w.a)}/modifiers/${w.gula}`, w.boss.cookie, 'PUT', { available: false })
    expect((await addItem(w, b.id, tea(w))).status).toBe(409) // required modifier unavailable: product cannot be ordered
    expect((await getBill(w, b.id)).items).toEqual([])
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_bill_item_modifiers').toArray().length)).toBe(0)
    // an assigned modifier that this outlet never offered
    await api(`${base(w.a)}/modifiers/${w.gula}`, w.boss.cookie, 'PUT', { available: true })
    await api(co(w, `products/${w.rice}/modifiers`), w.boss.cookie, 'PUT', { modifiers: [{ modifierId: extra }] })
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1, modifierIds: [extra] })).status).toBe(409)
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1 })).status).toBe(201) // optional and not chosen: fine
  })

  it('validates quantity, note, and size limits', async () => {
    const w = await world()
    const b = await bill(w)
    for (const bad of [{ qty: 0 }, { qty: 1001 }, { qty: 1.5 }, { qty: '2' }, { note: 'x'.repeat(201) }, { productId: 'x' }, { extra: 1 }, { modifierIds: 'x' }]) {
      expect((await addItem(w, b.id, { productId: w.rice, qty: 1, ...bad })).status).toBe(400)
    }
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 10_000_000_000 })
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1 })).status).toBe(201)
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1 })).status).toBe(409) // the bill total would exceed the cap
    expect((await getBill(w, b.id)).total).toBe(10_000_000_000)
    const c = await bill(w)
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 1000 })
    for (let i = 0; i < 100; i++) await addItem(w, c.id, { productId: w.rice, qty: 1 })
    expect((await addItem(w, c.id, { productId: w.rice, qty: 1 })).status).toBe(409) // at most 100 lines
    expect((await getBill(w, c.id)).items).toHaveLength(100)
  })

  it('needs an OPEN bill of this outlet and a cashier-level role', async () => {
    const w = await world()
    const b = await bill(w)
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await addItem(w, b.id, tea(w), who.cookie)).status).toBe(403)
    expect((await addItem(w, b.id, tea(w), w.staff.supervisor.cookie)).status).toBe(201)
    expect((await addItem(w, b.id, tea(w), w.boss.cookie, w.b)).status).toBe(404) // A's bill through B's URL
    await setStatus('resto_bills', b.id, 'PAID')
    const paid = await addItem(w, b.id, tea(w))
    expect(paid.status).toBe(409)
    await setStatus('resto_bills', b.id, 'CANCELED')
    expect((await addItem(w, b.id, tea(w))).status).toBe(409)
    expect((await getBill(w, b.id)).items).toHaveLength(1)
  })
})

describe('changing and canceling items', () => {
  const itemUrl = (w: World, billId: number, itemId: number, tail = '') => `${base(w.a)}/bills/${billId}/items/${itemId}${tail}`

  it('edits quantity and note while the item is ADDED, repricing the total from the snapshot', async () => {
    const w = await world()
    const b = await bill(w)
    const item = (await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))).body.bill.items[0]
    const edited = await api<{ bill: Bill }>(itemUrl(w, b.id, item.id), w.staff.cashier.cookie, 'PUT', { qty: 3, note: 'less ice' })
    expect(edited.status).toBe(200)
    expect(edited.body.bill.items[0]).toMatchObject({ qty: 3, note: 'less ice', lineTotal: 33000 })
    expect(edited.body.bill.total).toBe(33000)
    await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { price: 99000 })
    expect((await api<{ bill: Bill }>(itemUrl(w, b.id, item.id), w.staff.cashier.cookie, 'PUT', { qty: 1 })).body.bill.total).toBe(11000) // still the snapshot
    for (const bad of [{}, { qty: 0 }, { qty: 1001 }, { note: 'x'.repeat(201) }, { price: 1 }, { unitPrice: 1 }]) expect((await api(itemUrl(w, b.id, item.id), w.staff.cashier.cookie, 'PUT', bad)).status).toBe(400)
  })

  it('rejects stale edits with 409 and the current state: item already past ADDED, canceled, or the bill settled or canceled', async () => {
    const w = await world()
    const b = await bill(w)
    const items = (await addItem(w, b.id, tea(w))).body.bill.items
    const second = (await addItem(w, b.id, { productId: w.rice, qty: 1 })).body.bill.items[1]
    await setStatus('resto_bill_items', items[0].id, 'SENT')
    const sent = await api<{ error: string; current: { status: string } }>(itemUrl(w, b.id, items[0].id), w.staff.cashier.cookie, 'PUT', { qty: 2 })
    expect(sent.status).toBe(409)
    expect(sent.body.current).toMatchObject({ status: 'SENT' })
    expect((await api(itemUrl(w, b.id, second.id, '/cancel'), w.staff.cashier.cookie, 'POST', {})).status).toBe(200)
    const again = await api<{ current: { status: string } }>(itemUrl(w, b.id, second.id, '/cancel'), w.staff.cashier.cookie, 'POST', {})
    expect(again.status).toBe(409)
    expect(again.body.current).toMatchObject({ status: 'CANCELED' })
    expect((await api(itemUrl(w, b.id, second.id), w.staff.cashier.cookie, 'PUT', { qty: 5 })).status).toBe(409)
    await setStatus('resto_bills', b.id, 'PAID')
    expect((await api(itemUrl(w, b.id, items[0].id), w.staff.cashier.cookie, 'PUT', { qty: 5 })).status).toBe(409)
    expect((await api(itemUrl(w, b.id, items[0].id, '/cancel'), w.staff.cashier.cookie, 'POST', {})).status).toBe(409)
    const final = await getBill(w, b.id)
    expect(final.items.map(i => [i.qty, i.status])).toEqual([[1, 'SENT'], [1, 'CANCELED']])
  })

  it('cancels an ADDED item before settlement: excluded from the total, audited with the optional reason', async () => {
    const w = await world()
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    const rice = (await addItem(w, b.id, { productId: w.rice, qty: 2 })).body.bill.items[1]
    const canceled = await api<{ bill: Bill }>(itemUrl(w, b.id, rice.id, '/cancel'), w.staff.cashier.cookie, 'POST', { reason: 'salah pesan' })
    expect(canceled.body.bill.total).toBe(8000)
    expect(canceled.body.bill.itemCount).toBe(1)
    expect(canceled.body.bill.items[1]).toMatchObject({ status: 'CANCELED', statusReason: 'salah pesan', lineTotal: 30000 })
    const row = (await audit()).find(r => r.action === 'item.cancel')
    expect(row).toMatchObject({ entity: 'bill_item', entity_id: String(rice.id), outlet_id: w.a, reason: 'salah pesan', detail: `${b.number}: Nasi ×2` })
    for (const bad of [{ reason: 5 }, { reason: 'x'.repeat(301) }, { extra: 1 }]) expect((await api(itemUrl(w, b.id, rice.id, '/cancel'), w.staff.cashier.cookie, 'POST', bad)).status).toBe(400)
  })

  it('answers 404 for items of another bill or outlet and 403 for weak roles', async () => {
    const w = await world()
    const b1 = await bill(w), b2 = await bill(w)
    const item = (await addItem(w, b1.id, tea(w))).body.bill.items[0]
    expect((await api(itemUrl(w, b2.id, item.id), w.staff.cashier.cookie, 'PUT', { qty: 2 })).status).toBe(404) // item of another bill
    expect((await api(itemUrl(w, b2.id, item.id, '/cancel'), w.staff.cashier.cookie, 'POST', {})).status).toBe(404)
    expect((await api(`${base(w.b)}/bills/${b1.id}/items/${item.id}`, w.boss.cookie, 'PUT', { qty: 2 })).status).toBe(404)
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await api(itemUrl(w, b1.id, item.id), who.cookie, 'PUT', { qty: 2 })).status).toBe(403)
    expect((await getBill(w, b1.id)).items[0].qty).toBe(1)
  })
})

describe('tables and occupancy', () => {
  it('assigns, moves, and clears the table of an OPEN bill, audited, same outlet and active tables only', async () => {
    const w = await world()
    const t1 = await table(w, 'T1'), t2 = await table(w, 'T2'), tb = await table(w, 'TB', w.b)
    const off = await table(w, 'T9')
    await api(`${base(w.a)}/tables/${off.id}`, w.boss.cookie, 'PUT', { active: false })
    const b = await bill(w)
    const put = (body: unknown) => api<{ bill: Bill }>(`${base(w.a)}/bills/${b.id}`, w.staff.cashier.cookie, 'PUT', body)
    expect((await put({ tableId: t1.id })).body.bill).toMatchObject({ tableId: t1.id, tableLabel: 'T1' })
    expect((await put({ tableId: t2.id })).body.bill.tableLabel).toBe('T2')
    expect((await put({ tableId: tb.id })).status).toBe(404)
    expect((await put({ tableId: 9999 })).status).toBe(404)
    expect((await put({ tableId: off.id })).status).toBe(409)
    expect((await put({ tableId: null })).body.bill.tableId).toBeNull()
    expect((await put({ customerName: 'Budi', notes: 'catatan' })).body.bill).toMatchObject({ customerName: 'Budi', notes: 'catatan' })
    for (const bad of [{}, { tableId: 0 }, { customerName: 'x'.repeat(101) }, { status: 'PAID' }]) expect((await put(bad)).status).toBe(400)
    const rows = (await audit()).filter(r => r.action === 'bill.table')
    expect(rows.map(r => r.detail)).toEqual([`${b.number}: — → T1`, `${b.number}: T1 → T2`, `${b.number}: T2 → —`])
  })

  it('refuses a table for takeaway and any change once the bill is not OPEN', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const take = await bill(w, { serviceType: 'TAKEAWAY' })
    expect((await api(`${base(w.a)}/bills/${take.id}`, w.staff.cashier.cookie, 'PUT', { tableId: t1.id })).status).toBe(409)
    const b = await bill(w, { tableId: t1.id })
    await setStatus('resto_bills', b.id, 'PAID')
    expect((await api(`${base(w.a)}/bills/${b.id}`, w.staff.cashier.cookie, 'PUT', { tableId: null })).status).toBe(409)
    expect((await api(`${base(w.a)}/bills/${b.id}`, w.staff.cashier.cookie, 'PUT', { customerName: 'x' })).status).toBe(409)
    expect((await getBill(w, b.id)).tableId).toBe(t1.id)
  })

  it('treats a table as occupied by any unclosed, non-canceled bill, several bills may share it, and blocks archiving it', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const b1 = await bill(w, { tableId: t1.id }), b2 = await bill(w, { tableId: t1.id, serviceMode: 'PREPAID' })
    const occupied = async () => (await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills.filter(b => b.tableId === t1.id).map(b => b.id)
    expect(await occupied()).toEqual([b2.id, b1.id])
    const archive = () => api(`${base(w.a)}/tables/${t1.id}`, w.boss.cookie, 'PUT', { active: false })
    expect((await archive()).status).toBe(409)
    await setStatus('resto_bills', b1.id, 'PAID') // paid but unclosed still occupies
    expect(await occupied()).toEqual([b2.id, b1.id])
    await api(`${base(w.a)}/bills/${b2.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'batal' })
    expect((await archive()).status).toBe(409) // b1 is paid but not closed
    await inMain(sql => { sql.exec("UPDATE resto_bills SET closed_at = '2026-01-01T00:00:00Z', closed_by = 1 WHERE id = ?", b1.id) })
    expect(await occupied()).toEqual([])
    expect((await archive()).status).toBe(200)
    expect((await getBill(w, b1.id)).tableLabel).toBe('T1') // history keeps the table
  })
})

describe('canceling a bill', () => {
  it('needs a reason when it has active items, cancels its ADDED items, frees the table, and cannot be repeated', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const b = await bill(w, { tableId: t1.id })
    await addItem(w, b.id, tea(w))
    const url = `${base(w.a)}/bills/${b.id}/cancel`
    expect((await api(url, w.staff.cashier.cookie, 'POST', {})).status).toBe(400)
    expect((await api(url, w.staff.cashier.cookie, 'POST', { reason: '  ' })).status).toBe(400)
    const done = await api<{ bill: Bill }>(url, w.staff.cashier.cookie, 'POST', { reason: 'pelanggan pergi' })
    expect(done.status).toBe(200)
    expect(done.body.bill).toMatchObject({ status: 'CANCELED', cancelReason: 'pelanggan pergi', total: 0 })
    expect(done.body.bill.canceledAt).toBeTruthy()
    expect(done.body.bill.items[0].status).toBe('CANCELED')
    expect((await api(url, w.staff.cashier.cookie, 'POST', { reason: 'lagi' })).status).toBe(409)
    expect((await audit()).find(r => r.action === 'bill.cancel')).toMatchObject({ entity: 'bill', entity_id: String(b.id), reason: 'pelanggan pergi', detail: b.number })
    expect((await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills).toEqual([])
  })

  it('cancels an empty bill without a reason', async () => {
    const w = await world()
    const b = await bill(w)
    expect((await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', {})).status).toBe(200)
  })

  it('refuses a bill that is paid or has items in production or delivered, changing nothing', async () => {
    const w = await world()
    const b = await bill(w)
    const items = (await addItem(w, b.id, tea(w))).body.bill.items
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    const url = `${base(w.a)}/bills/${b.id}/cancel`
    for (const status of ['SENT', 'IN_PREP', 'READY', 'DELIVERED']) {
      await setStatus('resto_bill_items', items[0].id, status)
      const result = await api(url, w.staff.cashier.cookie, 'POST', { reason: 'x' })
      expect(result.status).toBe(409)
    }
    await setStatus('resto_bill_items', items[0].id, 'VOID') // a voided line no longer blocks
    await setStatus('resto_bills', b.id, 'PAID')
    expect((await api(url, w.staff.cashier.cookie, 'POST', { reason: 'x' })).status).toBe(409)
    await setStatus('resto_bills', b.id, 'OPEN')
    expect((await getBill(w, b.id)).items.map(i => i.status)).toEqual(['VOID', 'ADDED'])
    expect((await api(url, w.staff.cashier.cookie, 'POST', { reason: 'x' })).status).toBe(200)
  })

  it('is for cashier-level roles of the outlet', async () => {
    const w = await world()
    const b = await bill(w)
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await api(`${base(w.a)}/bills/${b.id}/cancel`, who.cookie, 'POST', {})).status).toBe(403)
    expect((await api(`${base(w.b)}/bills/${b.id}/cancel`, w.boss.cookie, 'POST', {})).status).toBe(404)
    expect((await getBill(w, b.id)).status).toBe('OPEN')
  })
})

describe('what bills lock in outlet setup', () => {
  it('rejects a timezone change once the outlet has a bill, even a canceled one (AC-12), but not on another outlet', async () => {
    const w = await world()
    const tz = (outletId: number, timezone: string) => api(co(w, `outlets/${outletId}`), w.boss.cookie, 'PUT', { timezone })
    expect((await tz(w.a, 'Asia/Makassar')).status).toBe(200) // no bill yet
    const b = await bill(w)
    expect((await tz(w.a, 'Asia/Jayapura')).status).toBe(409)
    await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    expect((await tz(w.a, 'Asia/Jayapura')).status).toBe(409)
    expect((await api<{ outlet: { timezone: string } }>(base(w.a), w.boss.cookie)).body.outlet.timezone).toBe('Asia/Makassar')
    expect((await tz(w.b, 'Asia/Jayapura')).status).toBe(200)
    expect((await tz(w.a, 'Asia/Makassar')).status).toBe(200) // repeating the current zone is not a change
  })

  it('blocks archiving an outlet or a station that still has unfinished bills, and allows it afterwards', async () => {
    const w = await world()
    const b = await bill(w)
    const archiveOutlet = () => api(co(w, `outlets/${w.a}`), w.boss.cookie, 'PUT', { active: false })
    expect((await archiveOutlet()).status).toBe(409)
    await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    expect((await archiveOutlet()).status).toBe(200)
    await api(co(w, `outlets/${w.a}`), w.boss.cookie, 'PUT', { active: true })
    const c = await bill(w)
    await addItem(w, c.id, tea(w))
    await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { published: false })
    const archiveStation = () => api(`${base(w.a)}/stations/${w.bar}`, w.boss.cookie, 'PUT', { active: false })
    expect((await archiveStation()).status).toBe(409) // an ADDED line still waits for this station
    await api(`${base(w.a)}/bills/${c.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'x' })
    expect((await archiveStation()).status).toBe(200)
  })
})

describe('integrity in the database', () => {
  it('cannot attach a table or station of another outlet to a bill or item, nor a takeaway to a table', async () => {
    const w = await world()
    const tb = await table(w, 'TB', w.b)
    const t1 = await table(w, 'T1')
    const b = await bill(w)
    const barB = (await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/stations`, { name: 'Bar B' })).id
    const insertBill = (tableId: number, type = 'DINE_IN') => inMain(sql => { sql.exec(`INSERT INTO resto_bills (outlet_id, company_id, number, business_date, seq, service_type, service_mode, table_id, created_by, created_at) VALUES (?, ?, ?, '2026-01-01', 99, ?, 'POSTPAID', ?, 1, '2026-01-01T00:00:00Z')`, w.a, w.companyId, `X-${tableId}-${type}`, type, tableId) })
    await expect(insertBill(tb.id)).rejects.toThrow()
    await expect(insertBill(t1.id, 'TAKEAWAY')).rejects.toThrow()
    await expect(inMain(sql => { sql.exec(`INSERT INTO resto_bill_items (bill_id, outlet_id, company_id, product_id, product_name, unit_price, qty, station_id, created_by) VALUES (?, ?, ?, ?, 'x', 1, 1, ?, 1)`, b.id, w.a, w.companyId, w.tea, barB) })).rejects.toThrow()
    await expect(inMain(sql => { sql.exec(`INSERT INTO resto_bill_items (bill_id, outlet_id, company_id, product_id, product_name, unit_price, qty, created_by) VALUES (?, ?, ?, ?, 'x', 1, 1, 1)`, b.id, w.b, w.companyId, w.tea) })).rejects.toThrow() // bill belongs to outlet A
    await expect(inMain(sql => { sql.exec(`INSERT INTO resto_bill_items (bill_id, outlet_id, company_id, product_id, product_name, unit_price, qty, status, created_by) VALUES (?, ?, ?, ?, 'x', 1, 1, 'COOKING', 1)`, b.id, w.a, w.companyId, w.tea) })).rejects.toThrow()
  })
})

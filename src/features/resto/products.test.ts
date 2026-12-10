import { describe, expect, it } from 'vitest'
import { api, createOutlet, inMain, rivalCompany } from './test-helpers'
import { audit, co, world, type World } from './test-world'

// The one product form (SPEC "Administration and menu" rev 2, AC-18) and the "Dapur" station every outlet starts with.

type Entry = { price: number; published: boolean; available: boolean; stationId: number | null; skipKitchen: boolean }
type FormData = { product: { id: number; name: string; modifiers: { modifierId: number }[] } | null; outlets: { id: number; code: string; stations: { id: number; name: string }[]; entry: Entry | null }[] }
const form = (w: World, query = '', cookie = w.boss.cookie) => api<FormData>(co(w, `product-form${query}`), cookie)
const save = (w: World, body: Record<string, unknown>, cookie = w.boss.cookie) => api<{ product: { id: number; name: string }; error?: string }>(co(w, 'product-form'), cookie, 'POST', body)
const dapur = async (w: World, outletId: number) => (await form(w)).body.outlets.find(o => o.id === outletId)!.stations.find(s => s.name === 'Dapur')!.id
const entries = (name: string) => inMain(sql => sql.exec<{ outlet_id: number; price: number; published: number }>(
  'SELECT m.outlet_id, m.price, m.published FROM resto_menu_items m JOIN resto_products p ON p.id = m.product_id WHERE p.name = ? ORDER BY m.outlet_id', name).toArray())
const products = (name: string) => inMain(sql => sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM resto_products WHERE name = ?', name).one().n)

describe('every outlet starts with a kitchen', () => {
  it('gives a new outlet a "Dapur" station, audited', async () => {
    const w = await world()
    const id = await createOutlet(w.boss.cookie, w.companyId, 'CCC', 'Outlet C')
    expect((await form(w)).body.outlets.find(o => o.id === id)!.stations.map(s => s.name)).toEqual(['Dapur'])
    expect((await audit()).filter(r => r.action === 'station.create' && r.outlet_id === id).map(r => r.detail)).toEqual(['Dapur'])
  })
})

describe('the product form (AC-18)', () => {
  it('creates the product and a published entry at one outlet in one save', async () => {
    const w = await world()
    const kitchen = await dapur(w, w.a)
    const saved = await save(w, { name: 'Sate Ayam', outlets: [{ outletId: w.a, sell: true, price: 25000, stationId: kitchen }] })
    expect(saved.status).toBe(201)
    expect(await entries('Sate Ayam')).toEqual([{ outlet_id: w.a, price: 25000, published: 1 }])
    const shown = (await form(w, `?productId=${saved.body.product.id}`)).body
    expect(shown.product!.name).toBe('Sate Ayam')
    expect(shown.outlets.map(o => [o.code, o.entry?.price ?? null, o.entry?.stationId ?? null])).toEqual([['AAA', 25000, kitchen], ['BBB', null, null]])
    expect((await audit()).map(r => r.action)).toEqual(expect.arrayContaining(['product.create', 'menu.price', 'menu.route', 'menu.publish']))
  })

  it('leaves nothing behind when a part fails: a station of another outlet, an invalid price, a missing kitchen', async () => {
    const w = await world()
    const atB = await dapur(w, w.b)
    expect((await save(w, { name: 'Sate Ayam', outlets: [{ outletId: w.a, sell: true, price: 25000, stationId: atB }] })).status).toBe(404)
    expect((await save(w, { name: 'Sate Ayam', outlets: [{ outletId: w.a, sell: true, price: -1, stationId: await dapur(w, w.a) }] })).status).toBe(400)
    expect((await save(w, { name: 'Sate Ayam', outlets: [{ outletId: w.a, sell: true, price: 25000 }] })).status).toBe(409)
    expect((await save(w, { name: 'Sate Ayam', outlets: [{ outletId: 999999, sell: true, price: 25000, skipKitchen: true }] })).status).toBe(404)
    expect(await products('Sate Ayam')).toBe(0)
    expect(await entries('Sate Ayam')).toEqual([])
    expect((await audit()).some(r => r.action === 'product.create' && r.detail === 'Sate Ayam')).toBe(false)
  })

  it('creates no entry at an unchecked outlet, and a special price at A leaves B alone (AC-01 holds)', async () => {
    const w = await world()
    const [ka, kb] = [await dapur(w, w.a), await dapur(w, w.b)]
    const both = [{ outletId: w.a, sell: true, price: 12000, stationId: ka }, { outletId: w.b, sell: true, price: 10000, stationId: kb }]
    const onlyA = await save(w, { name: 'Es Kopi', outlets: [both[0], { outletId: w.b, sell: false }] })
    expect(await entries('Es Kopi')).toEqual([{ outlet_id: w.a, price: 12000, published: 1 }])
    const id = onlyA.body.product.id
    expect((await save(w, { productId: id, name: 'Es Kopi', outlets: both })).status).toBe(200)
    expect((await save(w, { productId: id, name: 'Es Kopi', outlets: [{ ...both[0], price: 13000 }, both[1]] })).status).toBe(200)
    expect(await entries('Es Kopi')).toEqual([{ outlet_id: w.a, price: 13000, published: 1 }, { outlet_id: w.b, price: 10000, published: 1 }])
    // Unchecking B later withdraws it there; the entry keeps its price for when it comes back.
    await save(w, { productId: id, name: 'Es Kopi', outlets: [both[0], { outletId: w.b, sell: false }] })
    expect(await entries('Es Kopi')).toEqual([{ outlet_id: w.a, price: 12000, published: 1 }, { outlet_id: w.b, price: 10000, published: 0 }])
  })

  it('saves extra choices with the product, and renames it', async () => {
    const w = await world()
    const saved = await save(w, { name: 'Teh', modifiers: [{ modifierId: w.gula, required: true }], outlets: [{ outletId: w.a, sell: true, price: 5000, skipKitchen: true }] })
    const id = saved.body.product.id
    expect((await form(w, `?productId=${id}`)).body.product!.modifiers.map(m => m.modifierId)).toEqual([w.gula])
    await save(w, { productId: id, name: 'Teh Manis', modifiers: [], outlets: [] })
    const after = (await form(w, `?productId=${id}`)).body.product!
    expect([after.name, after.modifiers]).toEqual(['Teh Manis', []])
  })

  it('is for company admins of the company only', async () => {
    const w = await world()
    const body = { name: 'X', outlets: [] }
    expect((await save(w, body, w.staff.supervisor.cookie)).status).toBe(403)
    expect((await form(w, '', w.staff.supervisor.cookie)).status).toBe(403)
    const rival = await rivalCompany(w.admin)
    expect((await api(co(w, 'product-form'), rival.cookie, 'POST', body)).status).toBe(404)
    expect((await form(w, '?productId=999999')).status).toBe(404)
    expect((await save(w, { name: '', outlets: [] })).status).toBe(400)
    expect((await save(w, { name: 'Y', outlets: [{ outletId: w.a, sell: true }] })).status).toBe(400) // selling needs a price
  })
})

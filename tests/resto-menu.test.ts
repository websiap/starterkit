import { describe, expect, it } from 'vitest'
import { api, inMain, rivalCompany, setupCompany } from './resto-helpers'

type World = Awaited<ReturnType<typeof setupCompany>>
type Entry = { price: number; published: boolean; available: boolean; stationId: number | null; skipKitchen: boolean }
type MenuProduct = { productId: number; name: string; categoryName: string | null; productActive: boolean; entry: Entry | null; modifiers: { modifierId: number; required: boolean; isDefault: boolean }[] }
type OutletModifier = { modifierId: number; name: string; active: boolean; price: number | null; available: boolean }

const base = (outletId: number) => `/api/resto/outlets/${outletId}`
const co = (w: World, tail: string) => `/api/resto/companies/${w.companyId}/${tail}`
const audit = () => inMain(sql => sql.exec<{ action: string; entity: string; entity_id: string | null; outlet_id: number | null; detail: string | null }>('SELECT action, entity, entity_id, outlet_id, detail FROM resto_audit ORDER BY id').toArray())
const actions = async () => (await audit()).map(r => r.action)

async function make<T>(cookie: string, url: string, body: unknown): Promise<T> {
  const result = await api<Record<string, T>>(url, cookie, 'POST', body)
  if (result.status !== 201) throw new Error(`POST ${url}: ${result.status} ${JSON.stringify(result.body)}`)
  return Object.values(result.body)[0]
}
const station = (w: World, outletId: number, name: string) => make<{ id: number }>(w.boss.cookie, `${base(outletId)}/stations`, { name })
const product = (w: World, name: string) => make<{ id: number }>(w.boss.cookie, co(w, 'products'), { name })
const menu = async (cookie: string, outletId: number) => (await api<{ products: MenuProduct[] }>(`${base(outletId)}/menu`, cookie)).body.products
const put = (cookie: string, outletId: number, productId: number, body: unknown) => api<{ entry: Entry }>(`${base(outletId)}/menu/${productId}`, cookie, 'PUT', body)

describe('outlet menu (AC-01)', () => {
  it('gives the same product different prices and stations at two outlets, and editing one leaves the other unchanged', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    const barA = await station(w, w.a, 'Bar'), barB = await station(w, w.b, 'Bar B')
    expect((await put(w.boss.cookie, w.a, tea.id, { price: 8000, published: true, stationId: barA.id })).body.entry).toEqual({ price: 8000, published: true, available: true, stationId: barA.id, skipKitchen: false })
    expect((await put(w.boss.cookie, w.b, tea.id, { price: 12000, published: true, stationId: barB.id })).body.entry).toMatchObject({ price: 12000, stationId: barB.id })
    await put(w.staff.supervisor.cookie, w.a, tea.id, { price: 9000, available: false })
    expect((await menu(w.boss.cookie, w.a))[0].entry).toMatchObject({ price: 9000, available: false, stationId: barA.id })
    expect((await menu(w.boss.cookie, w.b))[0].entry).toEqual({ price: 12000, published: true, available: true, stationId: barB.id, skipKitchen: false })
  })

  it('lists every company product, with no entry until the outlet edits it, plus its modifier assignments and category', async () => {
    const w = await setupCompany()
    const drinks = await make<{ id: number }>(w.boss.cookie, co(w, 'categories'), { name: 'Minuman' })
    const tea = await make<{ id: number }>(w.boss.cookie, co(w, 'products'), { name: 'Es Teh', categoryId: drinks.id })
    await product(w, 'Nasi')
    const sugar = await make<{ id: number }>(w.boss.cookie, co(w, 'modifiers'), { name: 'Gula' })
    await api(co(w, `products/${tea.id}/modifiers`), w.boss.cookie, 'PUT', { modifiers: [{ modifierId: sugar.id, required: true }] })
    const list = await menu(w.staff.supervisor.cookie, w.a)
    expect(list.map(p => [p.name, p.categoryName, p.entry])).toEqual([['Es Teh', 'Minuman', null], ['Nasi', null, null]])
    expect(list[0].modifiers).toEqual([{ modifierId: sugar.id, required: true, isDefault: false }])
    expect((await menu(w.staff.cashier.cookie, w.a)).length).toBe(2)
  })

  it('needs a price on first edit, and an active station or skip-kitchen to publish', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    const bar = await station(w, w.a, 'Bar')
    expect((await put(w.boss.cookie, w.a, tea.id, { published: true })).status).toBe(400) // no price yet
    expect((await put(w.boss.cookie, w.a, tea.id, { price: 8000, published: true })).status).toBe(409) // no station
    expect((await put(w.boss.cookie, w.a, tea.id, { price: 8000 })).status).toBe(200) // draft is fine
    expect((await put(w.boss.cookie, w.a, tea.id, { published: true, skipKitchen: true })).body.entry).toMatchObject({ published: true, skipKitchen: true, stationId: null })
    expect((await put(w.boss.cookie, w.a, tea.id, { skipKitchen: false })).status).toBe(409) // published without station
    expect((await put(w.boss.cookie, w.a, tea.id, { skipKitchen: false, stationId: bar.id })).body.entry).toMatchObject({ skipKitchen: false, stationId: bar.id })
    expect((await put(w.boss.cookie, w.a, tea.id, { skipKitchen: true })).body.entry).toMatchObject({ skipKitchen: true, stationId: null }) // switching routing clears the station
    expect((await put(w.boss.cookie, w.a, tea.id, { skipKitchen: true, stationId: bar.id })).status).toBe(400) // contradictory
    await api(`${base(w.a)}/stations/${bar.id}`, w.boss.cookie, 'PUT', { active: false })
    expect((await put(w.boss.cookie, w.a, tea.id, { published: false, stationId: bar.id })).status).toBe(200) // an unpublished entry may keep pointing at an archived station
  })

  it('rejects publishing a product that is archived, and unpublishing still works', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    await put(w.boss.cookie, w.a, tea.id, { price: 8000, published: true, skipKitchen: true })
    await api(co(w, `products/${tea.id}`), w.boss.cookie, 'PUT', { active: false })
    expect((await menu(w.boss.cookie, w.a))[0].productActive).toBe(false)
    expect((await put(w.boss.cookie, w.a, tea.id, { price: 9000 })).status).toBe(200)
    expect((await put(w.boss.cookie, w.a, tea.id, { published: false })).body.entry.published).toBe(false)
    expect((await put(w.boss.cookie, w.a, tea.id, { published: true })).status).toBe(409)
  })

  it('rejects stations of another outlet or company and products of another company, writing nothing', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const tea = await product(w, 'Es Teh')
    const barB = await station(w, w.b, 'Bar B')
    const alienStation = await make<{ id: number }>(rival.cookie, `${base(rival.outletId)}/stations`, { name: 'Alien' })
    const alienProduct = await make<{ id: number }>(rival.cookie, `/api/resto/companies/${rival.companyId}/products`, { name: 'Alien' })
    expect((await put(w.boss.cookie, w.a, tea.id, { price: 5000, stationId: barB.id })).status).toBe(404)
    expect((await put(w.boss.cookie, w.a, tea.id, { price: 5000, stationId: alienStation.id })).status).toBe(404)
    expect((await put(w.boss.cookie, w.a, alienProduct.id, { price: 5000, skipKitchen: true })).status).toBe(404)
    expect((await put(w.boss.cookie, w.a, 9999, { price: 5000 })).status).toBe(404)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_menu_items').toArray().length)).toBe(0)
    expect((await menu(w.boss.cookie, w.a)).map(p => p.name)).toEqual(['Es Teh'])
  })

  it('is read by cashiers and managed by supervisors and admins only, within their own outlet', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    await put(w.boss.cookie, w.a, tea.id, { price: 8000, published: true, skipKitchen: true })
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) expect((await put(who.cookie, w.a, tea.id, { price: 1 })).status).toBe(403)
    expect((await api(`${base(w.a)}/menu`, w.staff.waiter.cookie)).status).toBe(403)
    expect((await api(`${base(w.a)}/menu`, w.staff.kitchen.cookie)).status).toBe(403)
    expect((await api(`${base(w.b)}/menu`, w.staff.supervisor.cookie)).status).toBe(404)
    expect((await put(w.staff.supervisor.cookie, w.b, tea.id, { price: 1 })).status).toBe(404)
    expect((await api(`${base(w.a)}/menu`, w.admin)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await api(`${base(w.a)}/menu`, rival.cookie)).status).toBe(404)
    expect((await menu(w.boss.cookie, w.a))[0].entry?.price).toBe(8000)
  })

  it('validates the body', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    for (const bad of [{}, { price: -1 }, { price: 1.5 }, { price: '100' }, { price: 10_000_000_001 }, { published: 'yes' }, { available: 1 }, { stationId: 0 }, { stationId: '1' }, { name: 'x' }]) {
      expect((await put(w.boss.cookie, w.a, tea.id, bad)).status).toBe(400)
    }
    expect((await api(`${base(w.a)}/menu/abc`, w.boss.cookie, 'PUT', { price: 1 })).status).toBe(400)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_menu_items').toArray().length)).toBe(0)
  })

  it('audits publication, price, availability, and routing changes with old and new values', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    const bar = await station(w, w.a, 'Bar')
    await put(w.boss.cookie, w.a, tea.id, { price: 8000 })
    await put(w.boss.cookie, w.a, tea.id, { published: true, stationId: bar.id })
    await put(w.boss.cookie, w.a, tea.id, { price: 9000 })
    await put(w.boss.cookie, w.a, tea.id, { available: false })
    await put(w.boss.cookie, w.a, tea.id, { skipKitchen: true })
    await put(w.boss.cookie, w.a, tea.id, { published: false })
    const rows = (await audit()).filter(r => r.entity === 'menu_item')
    expect(rows.map(r => [r.action, r.detail])).toEqual([
      ['menu.price', 'Es Teh: 8000'],
      ['menu.route', 'Es Teh: Bar'],
      ['menu.publish', 'Es Teh'],
      ['menu.price', 'Es Teh: 8000 → 9000'],
      ['menu.unavailable', 'Es Teh'],
      ['menu.route', 'Es Teh: lewati dapur'],
      ['menu.unpublish', 'Es Teh'],
    ])
    expect(rows.every(r => r.outlet_id === w.a && r.entity_id === String(tea.id))).toBe(true)
    const before = (await audit()).length
    await put(w.boss.cookie, w.a, tea.id, { price: 9000, available: false }) // nothing changes
    expect((await audit()).length).toBe(before)
  })

  it('cannot be built across companies or outlets by direct SQL (composite keys)', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const alienProduct = await make<{ id: number }>(rival.cookie, `/api/resto/companies/${rival.companyId}/products`, { name: 'Alien' })
    const barB = await station(w, w.b, 'Bar B')
    const tea = await product(w, 'Es Teh')
    const insert = (outlet: number, company: number, productId: number, stationId: number | null, published = 0) =>
      inMain(sql => { sql.exec('INSERT INTO resto_menu_items (outlet_id, company_id, product_id, price, published, station_id) VALUES (?, ?, ?, 1, ?, ?)', outlet, company, productId, published, stationId) })
    await expect(insert(w.a, w.companyId, alienProduct.id, null)).rejects.toThrow()
    await expect(insert(w.a, w.companyId, tea.id, barB.id)).rejects.toThrow()
    await expect(insert(w.a, rival.companyId, tea.id, null)).rejects.toThrow()
    await expect(insert(w.a, w.companyId, tea.id, null, 1)).rejects.toThrow() // published needs a station or skip-kitchen
  })
})

describe('station archive with menu', () => {
  it('is blocked while published menu entries are routed to the station', async () => {
    const w = await setupCompany()
    const tea = await product(w, 'Es Teh')
    const bar = await station(w, w.a, 'Bar')
    await put(w.boss.cookie, w.a, tea.id, { price: 8000, published: true, stationId: bar.id })
    expect((await api(`${base(w.a)}/stations/${bar.id}`, w.boss.cookie, 'PUT', { active: false })).status).toBe(409)
    await put(w.boss.cookie, w.a, tea.id, { published: false })
    expect((await api<{ station: { active: boolean } }>(`${base(w.a)}/stations/${bar.id}`, w.boss.cookie, 'PUT', { active: false })).body.station.active).toBe(false)
  })
})

describe('outlet modifiers', () => {
  const modUrl = (outletId: number, id?: number) => `${base(outletId)}/modifiers${id ? `/${id}` : ''}`
  const list = async (cookie: string, outletId: number) => (await api<{ modifiers: OutletModifier[] }>(modUrl(outletId), cookie)).body.modifiers

  it('are priced per outlet: the same shared modifier costs differently at two outlets', async () => {
    const w = await setupCompany()
    const sugar = await make<{ id: number }>(w.boss.cookie, co(w, 'modifiers'), { name: 'Gula' })
    expect(await list(w.staff.cashier.cookie, w.a)).toEqual([{ modifierId: sugar.id, name: 'Gula', active: true, price: null, available: false }])
    expect((await api(modUrl(w.a, sugar.id), w.staff.supervisor.cookie, 'PUT', { price: 1000 })).status).toBe(200)
    expect((await api(modUrl(w.b, sugar.id), w.boss.cookie, 'PUT', { price: 2500 })).status).toBe(200)
    await api(modUrl(w.a, sugar.id), w.boss.cookie, 'PUT', { price: 1500 })
    expect(await list(w.boss.cookie, w.a)).toMatchObject([{ price: 1500, available: true }])
    expect(await list(w.boss.cookie, w.b)).toMatchObject([{ price: 2500, available: true }])
    await api(modUrl(w.a, sugar.id), w.boss.cookie, 'PUT', { available: false })
    expect(await list(w.boss.cookie, w.a)).toMatchObject([{ price: 1500, available: false }])
    expect((await audit()).filter(r => r.entity === 'outlet_modifier').map(r => [r.action, r.detail])).toEqual([
      ['menu.modifier_price', 'Gula: 1000'], ['menu.modifier_price', 'Gula: 2500'], ['menu.modifier_price', 'Gula: 1000 → 1500'], ['menu.modifier_unavailable', 'Gula'],
    ])
  })

  it('need a price to be offered, reject foreign modifiers and weak roles, and validate', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const sugar = await make<{ id: number }>(w.boss.cookie, co(w, 'modifiers'), { name: 'Gula' })
    const alien = await make<{ id: number }>(rival.cookie, `/api/resto/companies/${rival.companyId}/modifiers`, { name: 'Alien' })
    expect((await api(modUrl(w.a, sugar.id), w.boss.cookie, 'PUT', { available: true })).status).toBe(400)
    expect((await api(modUrl(w.a, alien.id), w.boss.cookie, 'PUT', { price: 1 })).status).toBe(404)
    expect((await api(modUrl(w.a, 9999), w.boss.cookie, 'PUT', { price: 1 })).status).toBe(404)
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) expect((await api(modUrl(w.a, sugar.id), who.cookie, 'PUT', { price: 1 })).status).toBe(403)
    expect((await api(modUrl(w.b, sugar.id), w.staff.supervisor.cookie, 'PUT', { price: 1 })).status).toBe(404)
    expect((await api(modUrl(w.a), w.staff.waiter.cookie)).status).toBe(403)
    expect((await api(modUrl(w.a), rival.cookie)).status).toBe(404)
    for (const bad of [{}, { price: -5 }, { price: 1.5 }, { available: 'x' }, { name: 'z' }]) expect((await api(modUrl(w.a, sugar.id), w.boss.cookie, 'PUT', bad)).status).toBe(400)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_outlet_modifiers').toArray().length)).toBe(0)
  })

  it('cannot reference another company modifier by direct SQL (composite keys)', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const alien = await make<{ id: number }>(rival.cookie, `/api/resto/companies/${rival.companyId}/modifiers`, { name: 'Alien' })
    await expect(inMain(sql => { sql.exec('INSERT INTO resto_outlet_modifiers (outlet_id, modifier_id, company_id, price) VALUES (?, ?, ?, 1)', w.a, alien.id, w.companyId) })).rejects.toThrow()
  })
})

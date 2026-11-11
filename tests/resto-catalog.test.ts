import { describe, expect, it } from 'vitest'
import { api, inMain, rivalCompany, setupCompany } from './resto-helpers'

type Named = { id: number; name: string; active: boolean }
type Product = { id: number; name: string; description: string; categoryId: number | null; active: boolean; modifiers: { modifierId: number; required: boolean; isDefault: boolean }[] }

const co = (companyId: number, tail: string) => `/api/resto/companies/${companyId}/${tail}`
const actions = () => inMain(sql => sql.exec<{ action: string }>('SELECT action FROM resto_audit ORDER BY id').toArray().map(r => r.action))

async function create<T>(cookie: string, companyId: number, kind: 'categories' | 'modifiers' | 'products', body: unknown) {
  const result = await api<Record<string, T>>(co(companyId, kind), cookie, 'POST', body)
  if (result.status !== 201) throw new Error(`create ${kind}: ${result.status} ${JSON.stringify(result.body)}`)
  return Object.values(result.body)[0]
}

describe.each([['categories', 'category'], ['modifiers', 'modifier']] as const)('%s', (kind, single) => {
  it('are managed by the company admin, with names unique per company ignoring case, and archived instead of deleted', async () => {
    const w = await setupCompany()
    const first = await create<Named>(w.boss.cookie, w.companyId, kind, { name: 'Minuman' })
    expect(first).toEqual({ id: expect.any(Number), name: 'Minuman', active: true })
    expect((await api(co(w.companyId, kind), w.boss.cookie, 'POST', { name: 'minuman' })).status).toBe(409)
    const rival = await rivalCompany(w.admin)
    expect((await api(co(rival.companyId, kind), rival.cookie, 'POST', { name: 'Minuman' })).status).toBe(201) // another company may reuse the name
    const renamed = await api<Record<string, Named>>(co(w.companyId, `${kind}/${first.id}`), w.boss.cookie, 'PUT', { name: 'Makanan' })
    expect(renamed.body[single].name).toBe('Makanan')
    const second = await create<Named>(w.boss.cookie, w.companyId, kind, { name: 'Dessert' })
    expect((await api(co(w.companyId, `${kind}/${second.id}`), w.boss.cookie, 'PUT', { name: 'makanan' })).status).toBe(409)
    expect((await api<Record<string, Named>>(co(w.companyId, `${kind}/${first.id}`), w.boss.cookie, 'PUT', { active: false })).body[single].active).toBe(false)
    expect((await api<Record<string, Named>>(co(w.companyId, `${kind}/${first.id}`), w.boss.cookie, 'PUT', { active: true })).body[single].active).toBe(true)
    const list = await api<Record<string, Named[]>>(co(w.companyId, kind), w.boss.cookie)
    expect(list.body[kind].map(r => r.name)).toEqual(['Dessert', 'Makanan'])
    expect(await actions()).toEqual(expect.arrayContaining([`${single}.create`, `${single}.update`, `${single}.archive`, `${single}.restore`]))
  })

  it('are closed to other roles, other companies, and bad input', async () => {
    const w = await setupCompany()
    const item = await create<Named>(w.boss.cookie, w.companyId, kind, { name: 'X' })
    for (const who of [w.staff.supervisor, w.staff.cashier, w.staff.waiter, w.staff.kitchen]) {
      expect((await api(co(w.companyId, kind), who.cookie)).status).toBe(403)
      expect((await api(co(w.companyId, kind), who.cookie, 'POST', { name: 'Y' })).status).toBe(403)
      expect((await api(co(w.companyId, `${kind}/${item.id}`), who.cookie, 'PUT', { name: 'Y' })).status).toBe(403)
    }
    const rival = await rivalCompany(w.admin)
    expect((await api(co(w.companyId, kind), rival.cookie)).status).toBe(404)
    expect((await api(co(w.companyId, kind), w.admin)).status).toBe(404)
    expect((await api(co(rival.companyId, `${kind}/${item.id}`), rival.cookie, 'PUT', { name: 'Stolen' })).status).toBe(404) // guessed id of another company
    for (const bad of [{}, { name: '' }, { name: 'x'.repeat(51) }, { name: 'ok', extra: 1 }, { name: 4 }]) expect((await api(co(w.companyId, kind), w.boss.cookie, 'POST', bad)).status).toBe(400)
    for (const bad of [{}, { active: 'no' }, { name: '' }]) expect((await api(co(w.companyId, `${kind}/${item.id}`), w.boss.cookie, 'PUT', bad)).status).toBe(400)
    expect((await api<Record<string, Named[]>>(co(w.companyId, kind), w.boss.cookie)).body[kind]).toEqual([item])
  })
})

describe('products', () => {
  it('are created with an optional category and edited by the company admin, names unique per company', async () => {
    const w = await setupCompany()
    const drinks = await create<Named>(w.boss.cookie, w.companyId, 'categories', { name: 'Minuman' })
    const tea = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Es Teh', description: 'Manis', categoryId: drinks.id })
    expect(tea).toEqual({ id: expect.any(Number), name: 'Es Teh', description: 'Manis', categoryId: drinks.id, active: true, modifiers: [] })
    const plain = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Nasi' })
    expect(plain).toMatchObject({ categoryId: null, description: '' })
    expect((await api(co(w.companyId, 'products'), w.boss.cookie, 'POST', { name: 'ES TEH' })).status).toBe(409)
    const edited = await api<{ product: Product }>(co(w.companyId, `products/${tea.id}`), w.boss.cookie, 'PUT', { name: 'Teh Manis', categoryId: null, description: '' })
    expect(edited.body.product).toMatchObject({ name: 'Teh Manis', categoryId: null, description: '' })
    expect((await api(co(w.companyId, `products/${plain.id}`), w.boss.cookie, 'PUT', { name: 'teh manis' })).status).toBe(409)
    expect((await api<{ product: Product }>(co(w.companyId, `products/${tea.id}`), w.boss.cookie, 'PUT', { active: false })).body.product.active).toBe(false)
    expect((await api<{ products: Product[] }>(co(w.companyId, 'products'), w.boss.cookie)).body.products.map(p => p.name)).toEqual(['Nasi', 'Teh Manis'])
    expect(await actions()).toEqual(expect.arrayContaining(['product.create', 'product.update', 'product.archive']))
  })

  it('reject a category of another company or an unknown one, writing nothing', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const alien = await create<Named>(rival.cookie, rival.companyId, 'categories', { name: 'Alien' })
    expect((await api(co(w.companyId, 'products'), w.boss.cookie, 'POST', { name: 'Es Teh', categoryId: alien.id })).status).toBe(404)
    expect((await api(co(w.companyId, 'products'), w.boss.cookie, 'POST', { name: 'Es Teh', categoryId: 9999 })).status).toBe(404)
    const tea = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Es Teh' })
    expect((await api(co(w.companyId, `products/${tea.id}`), w.boss.cookie, 'PUT', { categoryId: alien.id })).status).toBe(404)
    expect((await api<{ products: Product[] }>(co(w.companyId, 'products'), w.boss.cookie)).body.products).toEqual([tea])
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_products WHERE category_id IS NOT NULL').toArray().length)).toBe(0)
  })

  it('are closed to other roles and companies, and validate input', async () => {
    const w = await setupCompany()
    const tea = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Es Teh' })
    for (const who of [w.staff.supervisor, w.staff.cashier]) {
      expect((await api(co(w.companyId, 'products'), who.cookie)).status).toBe(403)
      expect((await api(co(w.companyId, 'products'), who.cookie, 'POST', { name: 'Y' })).status).toBe(403)
      expect((await api(co(w.companyId, `products/${tea.id}`), who.cookie, 'PUT', { name: 'Y' })).status).toBe(403)
      expect((await api(co(w.companyId, `products/${tea.id}/modifiers`), who.cookie, 'PUT', { modifiers: [] })).status).toBe(403)
    }
    const rival = await rivalCompany(w.admin)
    expect((await api(co(rival.companyId, `products/${tea.id}`), rival.cookie, 'PUT', { name: 'Stolen' })).status).toBe(404)
    expect((await api(co(rival.companyId, `products/${tea.id}/modifiers`), rival.cookie, 'PUT', { modifiers: [] })).status).toBe(404)
    for (const bad of [{}, { name: '' }, { name: 'x'.repeat(101) }, { name: 'ok', description: 'x'.repeat(301) }, { name: 'ok', categoryId: 0 }, { name: 'ok', categoryId: '1' }, { name: 'ok', price: 1 }]) {
      expect((await api(co(w.companyId, 'products'), w.boss.cookie, 'POST', bad)).status).toBe(400)
    }
    for (const bad of [{}, { active: 1 }, { categoryId: 'x' }, { id: 9 }]) expect((await api(co(w.companyId, `products/${tea.id}`), w.boss.cookie, 'PUT', bad)).status).toBe(400)
  })
})

describe('product modifiers', () => {
  it('are assigned as a complete set with required and default flags, and audited', async () => {
    const w = await setupCompany()
    const tea = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Es Teh' })
    const sugar = await create<Named>(w.boss.cookie, w.companyId, 'modifiers', { name: 'Gula' })
    const ice = await create<Named>(w.boss.cookie, w.companyId, 'modifiers', { name: 'Es' })
    const url = co(w.companyId, `products/${tea.id}/modifiers`)
    const set = await api<{ product: Product }>(url, w.boss.cookie, 'PUT', { modifiers: [{ modifierId: sugar.id, required: true, isDefault: true }, { modifierId: ice.id }] })
    expect(set.status).toBe(200)
    expect(set.body.product.modifiers).toEqual([{ modifierId: sugar.id, required: true, isDefault: true }, { modifierId: ice.id, required: false, isDefault: false }])
    const replaced = await api<{ product: Product }>(url, w.boss.cookie, 'PUT', { modifiers: [{ modifierId: ice.id, isDefault: true }] })
    expect(replaced.body.product.modifiers).toEqual([{ modifierId: ice.id, required: false, isDefault: true }])
    expect((await api<{ products: Product[] }>(co(w.companyId, 'products'), w.boss.cookie)).body.products[0].modifiers).toEqual(replaced.body.product.modifiers)
    expect(await actions()).toContain('product.modifiers')
    expect((await api<{ product: Product }>(url, w.boss.cookie, 'PUT', { modifiers: [] })).body.product.modifiers).toEqual([])
  })

  it('reject modifiers of another company, unknown ids, duplicates, and bad flags, changing nothing', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const tea = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Es Teh' })
    const sugar = await create<Named>(w.boss.cookie, w.companyId, 'modifiers', { name: 'Gula' })
    const alien = await create<Named>(rival.cookie, rival.companyId, 'modifiers', { name: 'Alien' })
    const url = co(w.companyId, `products/${tea.id}/modifiers`)
    await api(url, w.boss.cookie, 'PUT', { modifiers: [{ modifierId: sugar.id }] })
    expect((await api(url, w.boss.cookie, 'PUT', { modifiers: [{ modifierId: sugar.id }, { modifierId: alien.id }] })).status).toBe(404)
    expect((await api(url, w.boss.cookie, 'PUT', { modifiers: [{ modifierId: 9999 }] })).status).toBe(404)
    for (const bad of [{}, { modifiers: 'x' }, { modifiers: [{ modifierId: sugar.id }, { modifierId: sugar.id }] }, { modifiers: [{ modifierId: sugar.id, required: 'yes' }] }, { modifiers: [{}] }, { modifiers: [{ modifierId: sugar.id, price: 5 }] }]) {
      expect((await api(url, w.boss.cookie, 'PUT', bad)).status).toBe(400)
    }
    expect((await api<{ products: Product[] }>(co(w.companyId, 'products'), w.boss.cookie)).body.products[0].modifiers).toEqual([{ modifierId: sugar.id, required: false, isDefault: false }])
  })

  it('cannot link a product to another company modifier even by direct SQL (composite keys)', async () => {
    const w = await setupCompany()
    const rival = await rivalCompany(w.admin)
    const tea = await create<Product>(w.boss.cookie, w.companyId, 'products', { name: 'Es Teh' })
    const alien = await create<Named>(rival.cookie, rival.companyId, 'modifiers', { name: 'Alien' })
    await expect(inMain(sql => { sql.exec('INSERT INTO resto_product_modifiers (product_id, modifier_id, company_id) VALUES (?, ?, ?)', tea.id, alien.id, w.companyId) })).rejects.toThrow()
    await expect(inMain(sql => { sql.exec('INSERT INTO resto_product_modifiers (product_id, modifier_id, company_id) VALUES (?, ?, ?)', tea.id, alien.id, rival.companyId) })).rejects.toThrow()
  })
})

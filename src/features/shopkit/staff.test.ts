import { describe, expect, it, beforeEach } from 'vitest'
import type { Product } from './contract'
import type { AdminOrder } from './order'
import { productInput, readyStore } from './order.sample'
import { menuTarget, pageAllowed, parseAccess, PERMISSIONS, routeAccess, withViews, type Access, type Permission, type StaffMember } from './permissions'
import { accountSession, bootstrapAdmin, call, MULTIPLE_ADMINS } from '../../../tests/helpers'

const API = '/api/admin/shopkit'

describe('permissions', () => {
  it('has a rule for every admin route of shopkit, and none for the starter\'s', () => {
    const files = import.meta.glob('./routes/api/admin/shopkit/**/*.ts', { eager: true }) as Record<string, Record<string, unknown>>
    const missing = Object.entries(files).flatMap(([file, module]) => {
      const path = file.replace('./routes', '').replace(/\.ts$/, '').replace(/\/index$/, '').replace(/\[\w+\]/g, 'X1')
      return ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((method) => module[method] && routeAccess(method, path) === null).map((method) => `${method} ${path}`)
    })
    expect(Object.keys(files).length).toBeGreaterThan(50)
    expect(missing).toEqual([])
    for (const path of ['/mcp', '/api/admin/users', '/api/admin/backup', `${API}/unknown`]) expect(routeAccess('GET', path)).toBeNull()
  })

  it('adds the view an action needs, refuses unknown keys, and picks a menu\'s first open page', () => {
    expect(withViews(['order.refund', 'old.key'])).toEqual(['order.view', 'order.refund'])
    expect(parseAccess({ full: false, permissions: ['order.all'] })).toBeNull()
    expect(parseAccess({ full: true, permissions: ['order.view'] })).toEqual({ full: true, permissions: [] })
    const access: Access = { full: false, permissions: ['settings.payment'] }
    expect(menuTarget(access, '/admin/settings/general')).toBe('/admin/settings/payment')
    expect(menuTarget(access, '/admin/order')).toBeNull()
    expect(pageAllowed(access, '/admin/backup')).toBe(false)
    expect(menuTarget({ full: true, permissions: [] }, '/admin/backup')).toBe('/admin/backup')
  })
})

describe.skipIf(!MULTIPLE_ADMINS)('hak akses staf', () => {
  let owner = '', staff = '', staffId = 0
  const members = async () => (await call(`${API}/staff`, { cookie: owner })).json<StaffMember[]>()
  const limit = async (permissions: Permission[]) => expect((await call(`${API}/staff/${staffId}`, { method: 'PUT', cookie: owner, body: { full: false, permissions } })).status).toBe(200)
  const status = async (path: string, method = 'GET', body?: unknown) => (await call(path.startsWith('/') ? path : `${API}/${path}`, { method, cookie: staff, ...(body === undefined ? {} : { body }) })).status
  beforeEach(async () => {
    owner = (await bootstrapAdmin()).cookie
    staff = await accountSession(owner, 'kasir', 'admin')
    staffId = (await members()).find((m) => !m.self)!.id
  })

  it('is full until limited; then each action needs its permission and the system pages are closed', async () => {
    const { product, order } = await readyStore(owner, 10)
    const { number } = await order()
    expect(await status('/api/admin/users')).toBe(200)
    await limit(['order.payment', 'product.edit'])
    expect(await (await call(`${API}/access`, { cookie: staff })).json()).toEqual({ full: false, permissions: ['order.view', 'order.payment', 'product.view', 'product.edit'] })

    for (const path of ['/api/admin/users', '/api/admin/settings', '/api/admin/backup', 'staff', 'customers', 'discounts', 'reports/sales', 'export/orders', 'unknown']) expect([path, await status(path)]).toEqual([path, 403])
    expect(await status(`staff/${staffId}`, 'PUT', { full: true, permissions: [] })).toBe(403)
    expect(await status(`products/${product.code}`, 'DELETE')).toBe(403)
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'reject', reason: 'Stok rusak' })).toBe(403)
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'paid' })).toBe(200)
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'refund', mode: 'total', amount: null, reason: 'Batal' })).toBe(403)
    expect(await status(`orders/${number}/shipping`, 'POST', { action: 'pack' })).toBe(403)
    expect(await (await call(`${API}/home`, { cookie: staff })).json()).toMatchObject({ today: null, week: null, needs: { unshipped: 1 } })
    expect(await status(`/admin/order/print?type=invoice&n=${encodeURIComponent(number)}`)).toBe(200)

    await limit(['discount.view', 'data.export'])
    expect(await status('discounts')).toBe(200)
    expect(await status('export/customers')).toBe(403)
    expect(await status(`/admin/order/print?type=invoice&n=${encodeURIComponent(number)}`)).toBe(403)
    expect((await call(`${API}/staff/${staffId}`, { method: 'PUT', cookie: owner, body: { full: true, permissions: [] } })).status).toBe(200)
    expect(await status('/api/admin/users')).toBe(200)
  })

  it('hides cost prices without product.cost and keeps them when that staff saves the product', async () => {
    const priceRules = [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: 30_000 }]
    const { product, order } = await readyStore(owner, 10, { priceRules })
    const { number } = await order()
    await limit(['order.view', 'product.edit', 'product.create', 'report.sales', 'data.export'])
    const seen = await (await call(`${API}/products/${product.code}`, { cookie: staff })).json<Product>()
    expect(seen.priceRules[0]!.cost).toBeNull()
    const item = await (await call(`${API}/orders/${number}`, { cookie: staff })).json<AdminOrder>()
    expect([item.items[0]!.cost, item.profit]).toEqual([null, { total: 0, missingCost: 1 }])
    expect(await status('reports/sales?data=profit')).toBe(403)
    expect(await status('export/prices')).toBe(403)
    expect(await status('export/stocks')).toBe(200)
    const saved = await call(`${API}/products/${product.code}`, { method: 'PUT', cookie: staff, body: productInput(10, { priceRules: [{ ...priceRules[0]!, price: 55_000, cost: 1 }] }) })
    expect((await saved.json<Product>()).priceRules[0]).toMatchObject({ price: 55_000, cost: null })
    expect((await (await call(`${API}/products/${product.code}`, { cookie: owner })).json<Product>()).priceRules[0]).toMatchObject({ price: 55_000, cost: 30_000 })
  })

  it('never leaves the store without full access', async () => {
    const self = (await members()).find((m) => m.self)!
    expect((await call(`${API}/staff/${self.id}`, { method: 'PUT', cookie: owner, body: { full: false, permissions: [...PERMISSIONS] } })).status).toBe(409)
    expect((await call(`${API}/staff/999`, { method: 'PUT', cookie: owner, body: { full: true, permissions: [] } })).status).toBe(404)
    await limit(['order.view'])
    // The owner steps down to member: the staff account left is the only one, so it gets full access.
    expect((await call(`/api/admin/users/${self.id}`, { method: 'PUT', cookie: owner, body: { role: 'member', active: true } })).status).toBe(200)
    expect(await status('/api/admin/users')).toBe(200)
  })
})

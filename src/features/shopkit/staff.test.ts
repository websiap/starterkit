import { describe, expect, it, beforeEach } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import type { Product } from './contract'
import type { AdminOrder } from './order'
import { productInput, readyStore } from './order.sample'
import { menuTarget, pageAllowed, parseAccess, PERMISSIONS, requiredBy, routeAccess, withViews, type Access, type Permission, type StaffMember } from './permissions'
import { accountSession, bootstrapAdmin, call, MULTIPLE_ADMINS } from '../../../tests/helpers'

const API = '/api/admin/shopkit'

const adminRoutes = (() => {
  const files = import.meta.glob('./routes/api/admin/shopkit/**/*.ts', { eager: true }) as Record<string, Record<string, unknown>>
  return Object.entries(files).flatMap(([file, module]) => {
    const path = file.replace('./routes', '').replace(/\.ts$/, '').replace(/\/index$/, '').replace(/\[\w+\]/g, 'X1')
    return ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((method) => module[method]).map((method) => ({ method, path }))
  })
})()

const adminPageFiles = import.meta.glob('./routes/admin/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const adminSourceFiles = import.meta.glob('./admin/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('permissions', () => {
  it('has a rule for every admin route of shopkit, and none for the starter\'s', () => {
    const missing = adminRoutes.filter(({ method, path }) => routeAccess(method, path) === null).map(({ method, path }) => `${method} ${path}`)
    expect(adminRoutes.length).toBeGreaterThan(50)
    expect(missing).toEqual([])
    for (const path of ['/mcp', '/api/admin/users', '/api/admin/backup', `${API}/unknown`]) expect(routeAccess('GET', path)).toBeNull()
  })

  it('guards every non-redirect shopkit admin page route with withAccess and a rule in pageAllowed', () => {
    const unguarded: string[] = []
    const unmapped: string[] = []
    const none: Access = { full: false, permissions: [] }
    for (const [file, src] of Object.entries(adminPageFiles)) {
      if (src.includes('Navigate')) continue
      const path = '/admin/' + file.replace('./routes/admin/', '').replace(/\.tsx$/, '').replace(/\/index$/, '').replace(/\[\w+\]/g, 'X1')
      const normalized = path === '/admin/index' ? '/admin' : path
      if (!src.includes('withAccess(')) unguarded.push(normalized)
      if (normalized !== '/admin' && pageAllowed(none, normalized)) unmapped.push(normalized)
    }
    expect(unguarded).toEqual([])
    expect(unmapped).toEqual([])
  })

  it('enforces cross-group prerequisites, reports requiredBy labels, and checks dynamic admin pages', () => {
    expect(withViews(['point.edit'])).toEqual(['customer.view', 'point.view', 'point.edit'])
    expect(withViews(['balance.edit'])).toEqual(['customer.view', 'balance.view', 'balance.edit'])
    const picked = withViews(['point.redeem', 'point.edit', 'balance.edit'])
    expect(requiredBy(picked, 'point.view')).toEqual(['Proses penukaran hadiah', 'Ubah poin pelanggan'])
    expect(requiredBy(picked, 'balance.view')).toEqual(['Ubah saldo pelanggan'])
    expect(requiredBy(picked, 'customer.view')).toEqual(['Ubah poin pelanggan', 'Ubah saldo pelanggan'])
    expect(requiredBy(picked, 'point.edit')).toEqual([])
    expect(requiredBy(picked, 'balance.edit')).toEqual([])
    expect(requiredBy(withViews(['point.redeem']), 'customer.view')).toEqual([])
    expect(requiredBy(withViews(['customer.edit']), 'customer.view')).toEqual(['Tambah dan edit pelanggan'])

    const onlyOrders: Access = { full: false, permissions: ['order.view'] }
    expect(pageAllowed(onlyOrders, '/admin/order/list')).toBe(true)
    expect(pageAllowed(onlyOrders, '/admin/order/detail/ORD-1')).toBe(true)
    expect(pageAllowed(onlyOrders, '/admin/order/edit/ORD-1')).toBe(false)
    expect(pageAllowed(onlyOrders, '/admin/customer')).toBe(false)
    expect(pageAllowed(onlyOrders, '/admin/customer/C-001/detail')).toBe(false)
    expect(pageAllowed(onlyOrders, '/admin/customer/redemption')).toBe(false)
    expect(pageAllowed(onlyOrders, '/admin/staff')).toBe(false)
    expect(pageAllowed(onlyOrders, '/admin/staff/2')).toBe(false)
  })

  it('allows every permission alone (+ prerequisites) to open every list/form link shown to it', () => {
    const links: { label: string; to: string; shown: (a: Access) => boolean }[] = [
      // ProductList & ProductForm (view-only mode + product.create post-save/duplicate navigation)
      { label: 'ProductList Lihat/Edit', to: '/admin/product/edit/P-1', shown: (a) => a.full || a.permissions.includes('product.view') },
      { label: 'ProductList Duplikat nav', to: '/admin/product/edit/P-1', shown: (a) => a.full || a.permissions.includes('product.create') },
      { label: 'ProductForm save nav', to: '/admin/product/edit/P-1', shown: (a) => a.full || a.permissions.includes('product.create') },
      { label: 'ProductList Tambah Produk', to: '/admin/product/new', shown: (a) => a.full || a.permissions.includes('product.create') },
      { label: 'Inventory product link', to: '/admin/product/edit/P-1', shown: (a) => a.full || a.permissions.includes('product.view') },
      { label: 'Home low-stock link', to: '/admin/product/edit/P-1', shown: (a) => a.full || a.permissions.includes('product.view') },
      { label: 'Home Kelola Stok', to: '/admin/product/inventory', shown: (a) => a.full || a.permissions.includes('product.view') },
      { label: 'GoogleMerchant product link', to: '/admin/product/edit/P-1', shown: (a) => a.full || a.permissions.includes('product.view') },
      // DiscountList & DiscountForm (view-only mode)
      { label: 'DiscountList Lihat/Edit', to: '/admin/discount/edit/I-1', shown: (a) => a.full || a.permissions.includes('discount.view') },
      { label: 'DiscountList Tambah Diskon', to: '/admin/discount/new', shown: (a) => a.full || a.permissions.includes('discount.edit') },
      // PoList, PoDetail & PoForm (view-only mode)
      { label: 'PoList Lihat/Edit', to: '/admin/po/edit/PO-1', shown: (a) => a.full || a.permissions.includes('po.view') },
      { label: 'PoList Rekap', to: '/admin/po/detail/PO-1', shown: (a) => a.full || a.permissions.includes('po.view') },
      { label: 'PoDetail Lihat periode', to: '/admin/po/edit/PO-1', shown: (a) => a.full || a.permissions.includes('po.view') },
      { label: 'PoList Buat Periode', to: '/admin/po/new', shown: (a) => a.full || a.permissions.includes('po.manage') },
      { label: 'PoReport period link', to: '/admin/po/report/PO-1', shown: (a) => a.full || a.permissions.includes('po.report') },
      // OrderList & OrderDetail
      { label: 'OrderList Lihat', to: '/admin/order/detail/ORD-1', shown: (a) => a.full || a.permissions.includes('order.view') },
      { label: 'OrderDetail Edit', to: '/admin/order/edit/ORD-1', shown: (a) => a.full || a.permissions.includes('order.edit') },
      { label: 'OrderDetail Kirim', to: '/admin/order/fullfill/ORD-1', shown: (a) => a.full || a.permissions.includes('order.shipping') },
      { label: 'OrderDetail Retur', to: '/admin/order/return/ORD-1', shown: (a) => a.full || a.permissions.includes('order.shipping') },
      { label: 'DraftList Buat Draft', to: '/admin/order/draft/new', shown: (a) => a.full || a.permissions.includes('order.create') },
      { label: 'DraftList edit row', to: '/admin/order/draft/edit/DR-1', shown: (a) => a.full || a.permissions.includes('order.create') },
      // CustomerList & CustomerDetail
      { label: 'CustomerList detail', to: '/admin/customer/C-1/detail', shown: (a) => a.full || a.permissions.includes('customer.view') },
      { label: 'CustomerList/Detail Edit', to: '/admin/customer/C-1/edit', shown: (a) => a.full || a.permissions.includes('customer.edit') },
      { label: 'CustomerList Tambah', to: '/admin/customer/new', shown: (a) => a.full || a.permissions.includes('customer.edit') },
      // Bundles, Catalogs, Pages, Points
      { label: 'BundleList edit/new', to: '/admin/product/bundle/edit/B-1', shown: (a) => a.full || a.permissions.includes('product.bundle') },
      { label: 'BundleList new', to: '/admin/product/bundle/new', shown: (a) => a.full || a.permissions.includes('product.bundle') },
      { label: 'CatalogList edit', to: '/admin/product/catalog/edit/1', shown: (a) => a.full || a.permissions.includes('product.organize') },
      { label: 'CatalogList new', to: '/admin/product/catalog/new', shown: (a) => a.full || a.permissions.includes('product.organize') },
      { label: 'PageList edit', to: '/admin/design/page/edit/1', shown: (a) => a.full || a.permissions.includes('design.pages') },
      { label: 'PageList new', to: '/admin/design/page/new', shown: (a) => a.full || a.permissions.includes('design.pages') },
      { label: 'Home waiting redemptions', to: '/admin/customer/redemption', shown: (a) => a.full || a.permissions.includes('point.view') },
    ]
    const broken: string[] = []
    for (const perm of PERMISSIONS) {
      const access: Access = { full: false, permissions: withViews([perm]) }
      for (const link of links) {
        if (link.shown(access) && !pageAllowed(access, link.to)) {
          broken.push(`${perm} -> ${link.label} (${link.to})`)
        }
      }
    }
    expect(broken).toEqual([])
  })

  it('guards every cross-group <Link> to /admin/* in admin components with AdminLink or allowed()', () => {
    // Source file -> its own admin group prefix(es) (links within the same group stay plain <Link>).
    const ownGroups: Record<string, string[]> = {
      'AbandonedList.tsx': ['/admin/order/'],
      'BundleList.tsx': ['/admin/product/'],
      'CatalogForm.tsx': ['/admin/product/'],
      'CatalogList.tsx': ['/admin/product/'],
      'CustomerDetail.tsx': ['/admin/customer/'],
      'CustomerList.tsx': ['/admin/customer/'],
      'DeliveryNotice.tsx': [],
      'DiscountList.tsx': ['/admin/discount/'],
      'DraftList.tsx': ['/admin/order/'],
      'EmailLog.tsx': ['/admin/report/email'],
      'EmailTemplates.tsx': ['/admin/store/email'],
      'General.tsx': ['/admin/store/general'],
      'GoogleMerchant.tsx': ['/admin/app/'],
      'Home.tsx': ['/admin'],
      'Inventory.tsx': ['/admin/product/'],
      'OrderDetail.tsx': ['/admin/order/'],
      'OrderShipping.tsx': ['/admin/order/'],
      'OrderWhatsapp.tsx': ['/admin/order/'],
      'PageList.tsx': ['/admin/design/'],
      'Payment.tsx': ['/admin/store/payment'],
      'PoActions.tsx': ['/admin/po/'],
      'PoDetail.tsx': ['/admin/po/'],
      'PoForm.tsx': ['/admin/po/'],
      'PoList.tsx': ['/admin/po/'],
      'PoPartners.tsx': ['/admin/po/'],
      'PoPeriodReport.tsx': ['/admin/po/'],
      'PoReport.tsx': ['/admin/po/'],
      'ProductForm.tsx': ['/admin/product/list', '/admin/product/edit/', '/admin/product/new'],
      'ProductList.tsx': ['/admin/product/'],
      'RedemptionList.tsx': ['/admin/customer/redemption'],
      'ResellerApplications.tsx': ['/admin/reseller/'],
      'Reviews.tsx': ['/admin/product/review'],
      'SalesReport.tsx': ['/admin/report/sales'],
      'StaffList.tsx': ['/admin/staff', '/admin/users'], // Full-access only page.
      'StockHistory.tsx': ['/admin/report/stock'],
    }
    // Exceptions already guarded above the line by a variable (not a literal allowed() call on the same line).
    const guardedAbove = new Set([
      'Home.tsx:52', // seesSales
      'Home.tsx:63', // waitingRedemptions !== null (checks seesPoints)
      'Home.tsx:73', // seesProducts
      'Home.tsx:77', // seesProducts
      'Home.tsx:89', // currentAccess().full (setup checklist)
      'Payment.tsx:146', // currentAccess().full
      'RedemptionList.tsx:184', // allowed('customer.view') on line above
      'PoPeriodReport.tsx:79', // local link helper; callers are within /admin/po/
    ])
    const unguarded: string[] = []
    for (const [file, src] of Object.entries(adminSourceFiles)) {
      const name = file.replace('./admin/', '')
      const own = ownGroups[name] ?? []
      src.split('\n').forEach((line, i) => {
        if (!line.includes('<Link')) return
        const match = /to=(?:"(\/admin[^"]*)"|\{`(\/admin[^`]*)`\})/.exec(line)
        if (!match) return
        const target = (match[1] ?? match[2]!).split(/[?#]/)[0]!
        if (own.some((prefix) => target === prefix || target.startsWith(prefix))) return
        const ref = `${name}:${i + 1}`
        if (guardedAbove.has(ref)) return
        if (line.includes('allowed(')) return
        unguarded.push(`${ref} -> ${target}`)
      })
    }
    expect(unguarded).toEqual([])
  })

  it('adds the view an action needs, refuses unknown keys, and picks a menu\'s first open page', () => {
    expect(withViews(['order.refund', 'old.key'])).toEqual(['order.view', 'order.refund'])
    expect(parseAccess({ full: false, permissions: ['order.all'] })).toBeNull()
    expect(parseAccess({ full: true, permissions: ['order.view'] })).toEqual({ full: true, permissions: [] })
    const access: Access = { full: false, permissions: ['settings.payment'] }
    expect(menuTarget(access, '/admin/store')).toBe('/admin/store/payment')
    expect(menuTarget(access, '/admin/order')).toBeNull()
    expect(pageAllowed(access, '/admin/backup')).toBe(false)
    // Ulasan is under Produk: staff who answer reviews get that menu, and only that page of it.
    const reviews: Access = { full: false, permissions: withViews(['review.moderate']) }
    expect(reviews.permissions).toEqual(['review.view', 'review.moderate'])
    expect([menuTarget(reviews, '/admin/product'), pageAllowed(reviews, '/admin/product/review'), pageAllowed(reviews, '/admin/product/list'), menuTarget(reviews, '/admin/order')]).toEqual(['/admin/product/review', true, false, null])
    expect(pageAllowed({ full: false, permissions: ['product.view'] }, '/admin/product/review')).toBe(false)
    // Apps: Checkout Links picks products, so it needs Lihat produk; without it there is no menu.
    expect(menuTarget(access, '/admin/app')).toBeNull()
    expect(pageAllowed(access, '/admin/app/checkoutLinks')).toBe(false)
    expect(menuTarget({ full: false, permissions: ['product.view'] }, '/admin/app')).toBe('/admin/app/checkoutLinks')
    // Pelacakan has a permission of its own: neither picking products nor the general settings opens it.
    const marketing: Access = { full: false, permissions: ['settings.marketing'] }
    expect([menuTarget(marketing, '/admin/app'), pageAllowed(marketing, '/admin/app/checkoutLinks'), menuTarget(marketing, '/admin/store')]).toEqual(['/admin/app/tracking', false, null])
    expect(pageAllowed({ full: false, permissions: ['product.view', 'settings.general'] }, '/admin/app/tracking')).toBe(false)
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
    expect(await (await call(`${API}/access`, { cookie: staff })).json()).toEqual({ full: false, permissions: ['order.view', 'order.payment', 'product.view', 'product.edit'], pointsOn: false, pointsOpen: false, balanceOn: false, hasBalance: false, balanceUsed: false, affiliateOn: false, affiliateOpen: false })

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

  it('TC-28: only settings.marketing reads and changes the tracking ids', async () => {
    const ids = { meta: '123456789012345', tiktok: '', google: '', mode: 'ask' }
    await limit(['settings.general', 'settings.payment', 'settings.shipping', 'design.pages', 'product.view'])
    expect([await status('tracking'), await status('tracking', 'PUT', ids)]).toEqual([403, 403])
    await limit(['settings.marketing'])
    expect([await status('tracking'), await status('tracking', 'PUT', ids), await status('general', 'PUT', {})]).toEqual([200, 200, 403])
  })

  it('TC-28: only settings.marketing sees and changes the product feed', async () => {
    const all = async () => [await status('feed'), await status('feed', 'PUT', { on: true, verification: '' }), await status('feed/token', 'POST', {})]
    await limit(['settings.general', 'settings.payment', 'product.view', 'product.edit', 'design.pages'])
    expect(await all()).toEqual([403, 403, 403])
    expect(pageAllowed({ full: false, permissions: ['product.view', 'settings.general'] }, '/admin/app/googleShopping')).toBe(false)
    await limit(['settings.marketing'])
    expect(await all()).toEqual([200, 200, 200])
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

  it('enforces every admin route of shopkit against anon, member, empty staff, and granted staff', async () => {
    const member = await accountSession(owner, 'pembeli', 'member')
    const send = (method: string, path: string, cookie: string) =>
      path.endsWith('/media') || path.endsWith('/digital-files')
        ? call(path, { method, cookie, headers: { 'Content-Type': 'multipart/form-data; boundary=test' } })
        : call(path, { method, cookie, ...(method === 'GET' || method === 'DELETE' ? {} : { body: {} }) })

    // Anonymous and non-admin accounts are refused on every single admin endpoint.
    const anonFailures: string[] = []
    const memberFailures: string[] = []
    for (const { method, path } of adminRoutes) {
      const anonStatus = (await send(method, path, '')).status
      if (anonStatus !== 401) anonFailures.push(`${method} ${path}: ${anonStatus}`)
      const memberStatus = (await send(method, path, member)).status
      if (memberStatus !== 403) memberFailures.push(`${method} ${path}: ${memberStatus}`)
    }
    expect(anonFailures).toEqual([])
    expect(memberFailures).toEqual([])

    // Staff with zero permissions: only 'staff' routes pass; every 'full' and permission-gated route is 403.
    await limit([])
    const emptyFailures: string[] = []
    for (const { method, path } of adminRoutes) {
      const need = routeAccess(method, path)!
      const got = (await send(method, path, staff)).status
      if (need === 'staff') {
        if (got === 401 || got === 403 || got >= 500) emptyFailures.push(`${method} ${path} (staff): ${got}`)
      } else if (got !== 403) {
        emptyFailures.push(`${method} ${path} (${need === 'full' ? 'full' : need.join('|')}): ${got}`)
      }
    }
    expect(emptyFailures).toEqual([])

    // Staff granted one permission at a time: every route accepting that permission passes the access gate (never 401/403/5xx).
    const grantedFailures: string[] = []
    for (const permission of PERMISSIONS) {
      const matching = adminRoutes.filter(({ method, path }) => {
        const need = routeAccess(method, path)
        return Array.isArray(need) && need.includes(permission)
      })
      if (!matching.length) continue
      await limit([permission])
      for (const { method, path } of matching) {
        // Export checks an additional per-kind permission inside its handler; tested separately below.
        if (path === `${API}/export/X1`) continue
        // A PO List's files also need its own view; tested in po-follow.test.ts and po-report.test.ts.
        if (/\/po\/.*export$/.test(path)) continue
        // Payment action checks paymentPermission(action) inside its handler; tested separately below.
        if (path === `${API}/orders/X1/payment`) continue
        const got = (await send(method, path, staff)).status
        if (got === 401 || got === 403 || got >= 500) grantedFailures.push(`${permission} → ${method} ${path}: ${got}`)
      }
    }
    expect(grantedFailures).toEqual([])
  }, 20_000) // every route times four accounts: grows with the routes

  it('enforces per-action payment permissions, per-kind exports, home figures, and print page access', async () => {
    const member = await accountSession(owner, 'biasa', 'member')
    const { order } = await readyStore(owner, 10)
    const { number } = await order()

    // Print page is outside /api/admin/**, so it enforces auth, role, and order.view itself.
    expect((await call(`/admin/order/print?type=invoice&n=${encodeURIComponent(number)}`)).status).toBe(302)
    expect((await call(`/admin/order/print?type=invoice&n=${encodeURIComponent(number)}`, { cookie: member })).status).toBe(302)
    await limit([])
    expect(await status(`/admin/order/print?type=invoice&n=${encodeURIComponent(number)}`)).toBe(403)
    expect(await (await call(`${API}/home`, { cookie: staff })).json()).toEqual({ today: null, week: null, needs: null, delivery: null })

    // Home leaks neither sales to order-only staff nor order counts to sales-only staff.
    await limit(['report.sales'])
    const salesOnlyHome = await (await call(`${API}/home`, { cookie: staff })).json<{ today: unknown; week: unknown; needs: unknown }>()
    expect(salesOnlyHome.today).not.toBeNull()
    expect(salesOnlyHome.needs).toBeNull()
    await limit(['order.view'])
    const orderOnlyHome = await (await call(`${API}/home`, { cookie: staff })).json<{ today: unknown; week: unknown; needs: unknown }>()
    expect([orderOnlyHome.today, orderOnlyHome.week]).toEqual([null, null])
    expect(orderOnlyHome.needs).not.toBeNull()

    // What delivery still misses is for staff who can fix it.
    await limit(['settings.shipping'])
    expect(await (await call(`${API}/home`, { cookie: staff })).json()).toEqual({ today: null, week: null, needs: null, delivery: { regions: true, courier: true } })

    // Every payment action needs its own permission (cancel vs refund vs payment).
    await limit(['order.cancel'])
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'paid' })).toBe(403)
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'refund', mode: 'total', amount: null, reason: 'Batal' })).toBe(403)
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'reject', reason: 'Stok habis' })).toBe(200)

    await limit(['order.refund'])
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'paid' })).toBe(403)
    expect(await status(`orders/${number}/payment`, 'POST', { action: 'expire' })).toBe(403)
    expect([403, 401]).not.toContain(await status(`orders/${number}/payment`, 'POST', { action: 'cancel_refund' }))

    // Every export kind requires both data.export and the record's own view (plus product.cost for prices).
    await limit(['data.export'])
    for (const kind of ['orders', 'products', 'prices', 'stocks', 'weights', 'customers']) {
      expect([kind, await status(`export/${kind}`)]).toEqual([kind, 403])
    }
    await limit(['data.export', 'product.view'])
    for (const kind of ['products', 'stocks', 'weights']) expect([kind, await status(`export/${kind}`)]).toEqual([kind, 200])
    expect(await status('export/prices')).toBe(403)
    expect(await status('export/orders')).toBe(403)
    expect(await status('export/customers')).toBe(403)
    await limit(['data.export', 'product.view', 'product.cost'])
    expect(await status('export/prices')).toBe(200)
    await limit(['data.export', 'order.view'])
    expect(await status('export/orders')).toBe(200)
    await limit(['data.export', 'customer.view'])
    expect(await status('export/customers')).toBe(200)
  })

  it('hides cost prices on product duplicate, product restore, and sales report profit totals', async () => {
    const priceRules = [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: 30_000 }]
    const { product, order } = await readyStore(owner, 10, { priceRules })
    await order()
    await limit(['product.create', 'product.edit', 'product.delete', 'report.sales'])

    // Duplicate strips cost in the response while preserving the stored cost for the owner.
    const dupRes = await call(`${API}/products/${product.code}/duplicate`, { method: 'POST', cookie: staff })
    expect(dupRes.status).toBe(201)
    const dup = await dupRes.json<Product>()
    expect(dup.priceRules[0]!.cost).toBeNull()
    expect((await (await call(`${API}/products/${dup.code}`, { cookie: owner })).json<Product>()).priceRules[0]!.cost).toBe(30_000)

    // Delete archives a product that has orders; restore strips cost in the response while keeping it for the owner.
    expect((await call(`${API}/products/${product.code}`, { method: 'DELETE', cookie: owner })).status).toBe(200)
    const restoreRes = await call(`${API}/products/${product.code}/restore`, { method: 'POST', cookie: staff })
    expect(restoreRes.status).toBe(200)
    expect((await restoreRes.json<Product>()).priceRules[0]!.cost).toBeNull()
    expect((await (await call(`${API}/products/${product.code}`, { cookie: owner })).json<Product>()).priceRules[0]!.cost).toBe(30_000)

    // Sales report hides profit totals and refuses data=profit without product.cost.
    expect(await status('reports/sales?data=profit')).toBe(403)
    const sales = await (await call(`${API}/reports/sales`, { cookie: staff })).json<{ totals: { profit: number } }>()
    expect(sales.totals.profit).toBe(0)
  })

  it('leaves an existing staff row with point.edit without customer.view untouched until saved again', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, { storage }) => {
      storage.sql.exec(
        'INSERT INTO shopkit_staff_access (user_id, permissions, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET permissions = excluded.permissions',
        staffId, JSON.stringify(['point.view', 'point.edit']), Date.now(), 1,
      )
    })
    const before = await (await call(`${API}/access`, { cookie: staff })).json<{ permissions: string[] }>()
    expect(before.permissions).toEqual(['point.view', 'point.edit'])
    expect(await status('customers')).toBe(403)

    // Saving again through the API applies the new cross-group prerequisite.
    await limit(['point.edit'])
    const after = await (await call(`${API}/access`, { cookie: staff })).json<{ permissions: string[] }>()
    expect(after.permissions).toEqual(['customer.view', 'point.view', 'point.edit'])
    expect(await status('customers')).toBe(200)
  })
})

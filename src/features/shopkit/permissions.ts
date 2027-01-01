// Hak akses staf (pure): what a limited staff account may do, per action, and which permission each admin API route
// and page needs. The Worker asks `routeAccess` for every /api/admin request (staff-access.ts); the browser uses
// `can` and `pageAllowed` only to hide what the API would refuse. A route missing here is refused to limited staff.

export const PERMISSION_GROUPS = [
  { section: 'Penjualan', label: 'Order', items: [
    { key: 'order.view', label: 'Lihat order', hint: 'Daftar, detail, print, dan Checkout Tertinggal.' },
    { key: 'order.create', label: 'Buat order', hint: 'Draft dan duplikat order.' },
    { key: 'order.edit', label: 'Edit order', hint: 'Barang, alamat, stok order, label, dan catatan staf.' },
    { key: 'order.payment', label: 'Konfirmasi pembayaran', hint: 'Tandai Terbayar, Belum Dibayar, ubah metode dan total, isi ongkir.' },
    { key: 'order.cancel', label: 'Tolak order', hint: 'Tolak Order dan Tandai Expired.' },
    { key: 'order.refund', label: 'Refund' },
    { key: 'order.shipping', label: 'Kirim barang', hint: 'Packing, resi, retur, dan produk digital.' },
    { key: 'order.settings', label: 'Atur label dan pengingat', hint: 'Daftar label order, pengingat Checkout Tertinggal.' },
  ] },
  { section: 'Penjualan', label: 'Produk', items: [
    { key: 'product.view', label: 'Lihat produk dan stok' },
    { key: 'product.create', label: 'Tambah produk', hint: 'Termasuk duplikat.' },
    { key: 'product.edit', label: 'Edit produk', hint: 'Termasuk harga dan stok di formulir produk.' },
    { key: 'product.delete', label: 'Hapus produk' },
    { key: 'product.stock', label: 'Ubah stok', hint: 'Di halaman Kelola Stok.' },
    { key: 'product.cost', label: 'Lihat harga modal dan laba', hint: 'Di produk, order, dan laporan.' },
    { key: 'product.organize', label: 'Atur kategori, katalog, dan spesifikasi' },
    { key: 'product.bundle', label: 'Atur bundle' },
  ] },
  { section: 'Penjualan', label: 'Ulasan', items: [
    { key: 'review.view', label: 'Lihat ulasan', hint: 'Dengan nomor ordernya.' },
    { key: 'review.moderate', label: 'Sembunyikan dan balas ulasan' },
  ] },
  { section: 'Penjualan', label: 'Diskon', items: [
    { key: 'discount.view', label: 'Lihat diskon' },
    { key: 'discount.edit', label: 'Tambah dan edit diskon' },
    { key: 'discount.delete', label: 'Hapus diskon' },
  ] },
  { section: 'Penjualan', label: 'PO List', items: [
    { key: 'po.view', label: 'Lihat PO List' },
    { key: 'po.manage', label: 'Atur PO List', hint: 'Buat, terbitkan, buka pembayaran, batalkan, dan selesaikan periode.' },
    { key: 'po.lists', label: 'Ubah komitmen reseller', hint: 'Mengurangi jumlah, memperpanjang batas bayar, dan mencatat tindakan. Memindah grup juga perlu Edit pelanggan.' },
    { key: 'po.report', label: 'Lihat laporan PO', hint: 'Laba hanya tampil dengan Lihat harga modal dan laba.' },
  ] },
  { section: 'Pelanggan', label: 'Pelanggan', items: [
    { key: 'customer.view', label: 'Lihat pelanggan' },
    { key: 'customer.edit', label: 'Tambah dan edit pelanggan' },
    { key: 'customer.delete', label: 'Hapus pelanggan' },
    { key: 'customer.login', label: 'Login sebagai pelanggan', hint: 'Termasuk mengubah password pelanggan.' },
    { key: 'reseller.manage', label: 'Atur reseller', hint: 'Grup, formulir, dan persetujuan pendaftaran.' },
  ] },
  { section: 'Pelanggan', label: 'Poin Loyalitas', items: [
    { key: 'point.view', label: 'Lihat poin dan penukaran', hint: 'Penukaran Hadiah tanpa nomor rekening. Untuk melihat poin di halaman pelanggan, perlu Lihat pelanggan.' },
    { key: 'point.redeem', label: 'Proses penukaran hadiah', hint: 'Setujui, tolak, selesaikan; melihat nomor rekening dan alamat.' },
    { key: 'point.edit', label: 'Ubah poin pelanggan', hint: 'Ubah Poin di halaman pelanggan. Perlu Lihat pelanggan.' },
    { key: 'point.manage', label: 'Atur poin dan hadiah', hint: 'Apps > Poin Loyalitas.' },
  ] },
  { section: 'Pelanggan', label: 'Saldo Pelanggan', items: [
    { key: 'balance.view', label: 'Lihat saldo pelanggan', hint: 'Saldo dan riwayat di halaman pelanggan (perlu Lihat pelanggan), serta total saldo.' },
    { key: 'balance.edit', label: 'Ubah saldo pelanggan', hint: 'Ubah Saldo di halaman pelanggan. Perlu Lihat pelanggan.' },
    { key: 'balance.manage', label: 'Atur saldo', hint: 'Apps > Saldo Pelanggan.' },
  ] },
  { section: 'Pelanggan', label: 'Afiliasi', items: [
    { key: 'affiliate.view', label: 'Lihat afiliasi', hint: 'Daftar anggota tanpa nomor rekening lengkap.' },
    { key: 'affiliate.manage', label: 'Atur afiliasi', hint: 'Pengaturan program, syarat, setujui/tolak/hentikan, ubah kode. Perlu Lihat pelanggan.' },
    { key: 'affiliate.payout', label: 'Cairkan komisi', hint: 'Mencairkan dan membatalkan pencairan komisi, serta melihat nomor rekening lengkap.' },
  ] },
  { section: 'Toko', label: 'Laporan', items: [
    { key: 'report.sales', label: 'Laporan penjualan', hint: 'Termasuk angka penjualan di Home.' },
    { key: 'report.stock', label: 'Riwayat stok' },
    { key: 'report.email', label: 'Riwayat email' },
    { key: 'data.export', label: 'Export data', hint: 'Untuk data yang boleh dilihat.' },
  ] },
  { section: 'Toko', label: 'Tampilan', items: [
    { key: 'design.pages', label: 'Halaman Tambahan' },
  ] },
  { section: 'Toko', label: 'Pengaturan', items: [
    { key: 'settings.general', label: 'Pengaturan general' },
    { key: 'settings.payment', label: 'Pengaturan pembayaran', hint: 'Termasuk rekening tujuan transfer.' },
    { key: 'settings.shipping', label: 'Pengaturan pengiriman' },
    { key: 'settings.marketing', label: 'Pelacakan dan Google Merchant', hint: 'Di menu Apps.' },
    { key: 'design.templates', label: 'Template email dan WhatsApp' },
  ] },
] as const satisfies readonly { section: string; label: string; items: readonly { key: string; label: string; hint?: string }[] }[]

export type Permission = (typeof PERMISSION_GROUPS)[number]['items'][number]['key']
export const PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key))

/** A staff account's access. `full` (today's default) opens everything, the system pages and Hak Akses included. */
export type Access = { full: boolean; permissions: readonly Permission[] }
export const FULL_ACCESS: Access = { full: true, permissions: [] }
export type StaffMember = { id: number; username: string; name: string; active: boolean; self: boolean } & Access

export const can = (access: Access, ...any: Permission[]) => access.full || any.some((p) => access.permissions.includes(p))

export const NO_ACCESS_TEXT = 'Anda tidak punya akses untuk ini. Minta pemilik toko mengaturnya di Hak Akses.'

const VIEWS: Record<string, Permission> = { order: 'order.view', product: 'product.view', customer: 'customer.view', discount: 'discount.view', po: 'po.view', review: 'review.view', point: 'point.view', balance: 'balance.view', affiliate: 'affiliate.view' }
const EXTRA_REQUIRES: Partial<Record<Permission, readonly Permission[]>> = {
  'point.edit': ['customer.view'],
  'balance.edit': ['customer.view'],
  'affiliate.manage': ['customer.view'],
}

const PERMISSION_LABELS = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.key, i.label])),
) as Record<Permission, string>

/** Direct prerequisites of `key`: its group's `view` permission plus any cross-group prerequisite. */
export function prerequisites(key: Permission): readonly Permission[] {
  const out: Permission[] = []
  const view = VIEWS[key.split('.')[0]!]
  if (view && view !== key) out.push(view)
  for (const req of EXTRA_REQUIRES[key] ?? []) if (req !== key && !out.includes(req)) out.push(req)
  return out
}

/** Labels of currently picked permissions that require `key` (so `key` stays ticked while they are on). */
export function requiredBy(picked: readonly Permission[], key: Permission): string[] {
  return PERMISSIONS
    .filter((p) => p !== key && picked.includes(p) && prerequisites(p).includes(key))
    .map((p) => PERMISSION_LABELS[p])
}

/** Known permissions once each, in list order, adding only same-group `view` (for reading existing stored rows). */
export function withSameGroupViews(keys: readonly unknown[]): Permission[] {
  const set = new Set<unknown>(keys)
  for (const key of PERMISSIONS) if (set.has(key) && VIEWS[key.split('.')[0]!]) set.add(VIEWS[key.split('.')[0]!]!)
  return PERMISSIONS.filter((p) => set.has(p))
}

/** Known permissions once each, in list order, with every prerequisite that any picked permission needs. */
export function withViews(keys: readonly unknown[]): Permission[] {
  const set = new Set<unknown>(keys)
  let changed = true
  while (changed) {
    changed = false
    for (const key of PERMISSIONS) {
      if (!set.has(key)) continue
      for (const req of prerequisites(key)) {
        if (!set.has(req)) { set.add(req); changed = true }
      }
    }
  }
  return PERMISSIONS.filter((p) => set.has(p))
}

export function parseAccess(value: unknown): Access | null {
  const v = value as { full?: unknown; permissions?: unknown } | null
  if (!v || typeof v !== 'object' || typeof v.full !== 'boolean' || !Array.isArray(v.permissions) || v.permissions.length > 200) return null
  if (!v.permissions.every((p) => (PERMISSIONS as readonly unknown[]).includes(p))) return null
  return { full: v.full, permissions: v.full ? [] : withViews(v.permissions) }
}

/** Who may use a route: any staff account, only full access, or one of these permissions. */
export type RouteAccess = 'staff' | 'full' | readonly Permission[]

const PAYMENT: readonly Permission[] = ['order.payment', 'order.cancel', 'order.refund']
// Methods and path under /api/admin/shopkit; `*` is one segment. GETs that only fill a picker or a form (couriers,
// categories, labels, regions) are open to every staff account; the first match wins.
const ROUTES: [methods: string, path: string, access: RouteAccess][] = [
  ['GET', 'access', 'staff'],
  ['GET', 'staff', 'full'], ['PUT', 'staff/*', 'full'],
  ['GET', 'home', 'staff'],
  ['GET', 'orders', ['order.view']], ['POST', 'orders/print-marks', ['order.view']],
  ['GET', 'orders/*', ['order.view']], ['PUT', 'orders/*', ['order.edit']],
  ['POST', 'orders/*/payment', PAYMENT], ['POST', 'orders/*/shipping', ['order.shipping']], ['POST', 'orders/*/digital', ['order.shipping']],
  ['POST', 'orders/*/duplicate', ['order.create']], ['POST', 'orders/*/label', ['order.edit']], ['PUT', 'orders/*/note', ['order.edit']],
  ['POST', 'orders/*/stock', ['order.edit']], ['GET', 'orders/*/whatsapp', ['order.view']],
  ['GET POST', 'drafts', ['order.create']], ['GET PUT DELETE', 'drafts/*', ['order.create']], ['POST', 'drafts/*/finalize', ['order.create']],
  ['GET', 'abandoned', ['order.view']], ['PUT', 'abandoned', ['order.settings']], ['DELETE', 'abandoned/*', ['order.edit']],
  ['GET', 'order-labels', 'staff'], ['POST', 'order-labels', ['order.settings']], ['PUT DELETE', 'order-labels/*', ['order.settings']],
  // Order, discount, and bundle forms pick products and customers too.
  ['GET', 'products', ['product.view', 'order.create', 'order.edit', 'discount.edit', 'product.bundle', 'po.manage']], ['POST', 'products', ['product.create']],
  ['GET', 'products/*', ['product.view', 'order.create', 'order.edit', 'discount.edit', 'product.bundle']],
  ['PUT', 'products/*', ['product.edit']], ['DELETE', 'products/*', ['product.delete']],
  ['POST', 'products/*/duplicate', ['product.create']], ['POST', 'products/*/restore', ['product.edit']],
  ['POST', 'digital-files', ['product.create', 'product.edit']],
  ['POST', 'media', ['product.create', 'product.edit', 'product.bundle', 'settings.shipping', 'design.pages', 'point.manage']],
  ['GET', 'inventory', ['product.view']], ['POST', 'inventory/*', ['product.stock']],
  ['GET', 'categories', 'staff'], ['POST', 'categories', ['product.organize']], ['POST', 'categories/order', ['product.organize']], ['PUT DELETE', 'categories/*', ['product.organize']],
  ['GET', 'catalogs', 'staff'], ['POST', 'catalogs', ['product.organize']], ['POST', 'catalogs/preview', ['product.organize']], ['GET PUT DELETE', 'catalogs/*', ['product.organize']],
  ['GET', 'specs', 'staff'], ['POST', 'specs', ['product.organize']], ['PUT DELETE', 'specs/*', ['product.organize']],
  ['GET POST', 'bundles', ['product.bundle']], ['GET PUT DELETE', 'bundles/*', ['product.bundle']],
  ['GET', 'reviews', ['review.view']], ['POST', 'reviews/*', ['review.moderate']],
  ['GET', 'customers', ['customer.view', 'order.create', 'discount.edit']], ['POST', 'customers', ['customer.edit']],
  ['GET', 'customers/*', ['customer.view', 'order.create']], ['PUT', 'customers/*', ['customer.edit']], ['DELETE', 'customers/*', ['customer.delete']],
  ['GET', 'customers/*/delete-info', ['customer.delete']],
  ['GET', 'customers/*/points', ['point.view']], ['POST', 'customers/*/points', ['point.edit']],
  ['GET', 'customers/*/balance', ['balance.view']], ['POST', 'customers/*/balance', ['balance.edit']],
  ['GET', 'customers/*/affiliate', ['affiliate.view']],
  ['POST', 'customers/*/login-as', ['customer.login']], ['PUT', 'customers/*/password', ['customer.login']],
  ['GET PUT', 'balance', ['balance.manage']], ['GET', 'balance/overview', ['balance.view']], ['POST', 'balance/reconcile', ['balance.manage']],
  ['GET PUT', 'affiliate', ['affiliate.manage']],
  ['GET', 'affiliates', ['affiliate.view']], ['POST', 'affiliates', ['affiliate.manage']],
  ['GET', 'affiliates/*', ['affiliate.view']], ['POST', 'affiliates/*', ['affiliate.manage']],
  ['GET', 'commissions', ['affiliate.view']], ['POST', 'commissions/*/refuse', ['affiliate.manage']],
  ['GET', 'affiliates/*/commissions', ['affiliate.view']], ['POST', 'affiliates/*/commission', ['affiliate.manage']],
  ['GET POST', 'affiliate-payouts', ['affiliate.payout']],
  ['GET', 'affiliate-payouts/preview', ['affiliate.payout']],
  ['POST', 'affiliate-payouts/*/cancel', ['affiliate.payout']],
  ['GET PUT', 'points', ['point.manage']], ['GET', 'points/count-preview', ['point.manage']],
  ['GET POST', 'rewards', ['point.manage']], ['POST', 'rewards/order', ['point.manage']], ['GET PUT', 'rewards/schedule', ['point.manage']],
  ['PUT DELETE', 'rewards/*', ['point.manage']],
  ['POST', 'reward-windows', ['point.manage']], ['PUT DELETE', 'reward-windows/*', ['point.manage']],
  ['GET', 'redemptions', ['point.view']], ['GET', 'redemptions/*', ['point.view']], ['POST', 'redemptions/*', ['point.redeem']],
  ['POST', 'orders/*/refund-preview', ['order.refund']],
  ['GET', 'resellers', 'staff'], ['POST', 'resellers', ['reseller.manage']], ['PUT DELETE', 'resellers/*', ['reseller.manage']],
  ['GET', 'reseller-applications', ['reseller.manage']], ['POST', 'reseller-applications/*', ['reseller.manage']], ['GET PUT', 'reseller-form', ['reseller.manage']],
  ['GET', 'discounts', ['discount.view']], ['POST', 'discounts', ['discount.edit']],
  ['GET', 'discounts/*', ['discount.view']], ['PUT', 'discounts/*', ['discount.edit']], ['DELETE', 'discounts/*', ['discount.delete']],
  ['GET', 'po', ['po.view']], ['POST', 'po', ['po.manage']], ['GET', 'po/*', ['po.view']], ['PUT DELETE', 'po/*', ['po.manage']], ['POST', 'po/*/action', ['po.manage']],
  ['GET', 'po/*/lists', ['po.view']], ['POST', 'po/*/lists', ['po.lists']], ['POST', 'po/*/follow', ['po.lists']], ['GET', 'po/*/export', ['data.export']],
  ['GET', 'po-report', ['po.report']], ['GET', 'po-report/*', ['po.report']],
  ['GET', 'reports/sales', ['report.sales']], ['GET', 'stock-history', ['report.stock']],
  ['GET', 'email-log', ['report.email']], ['GET', 'email-log/*', ['report.email']], ['GET', 'export/*', ['data.export']],
  ['GET POST', 'pages', ['design.pages']], ['POST', 'pages/order', ['design.pages']], ['GET PUT DELETE', 'pages/*', ['design.pages']],
  ['GET', 'email-templates', ['design.templates']], ['PUT DELETE', 'email-templates/*', ['design.templates']], ['POST', 'email-templates/*/test', ['design.templates']],
  ['GET', 'whatsapp-templates', 'staff'], ['POST', 'whatsapp-templates', ['design.templates']], ['PUT DELETE', 'whatsapp-templates/*', ['design.templates']],
  ['GET', 'general', 'staff'], ['PUT', 'general', ['settings.general']],
  ['GET PUT', 'tracking', ['settings.marketing']],
  ['GET PUT', 'feed', ['settings.marketing']], ['POST', 'feed/token', ['settings.marketing']],
  ['GET', 'payment', 'staff'], ['PUT', 'payment', ['settings.payment']], ['POST', 'payment/test', ['settings.payment']],
  ['GET', 'shipping', 'staff'], ['PUT', 'shipping', ['settings.shipping']], ['GET', 'shipping/quote', 'staff'],
  ['GET', 'couriers', 'staff'], ['POST', 'couriers', ['settings.shipping']], ['GET PUT DELETE', 'couriers/*', ['settings.shipping']],
  ['GET', 'regions', 'staff'], ['PUT', 'regions', ['settings.shipping']], ['POST', 'regions/sync', ['settings.shipping', 'settings.general']],
  ['GET', 'regions/search', 'staff'], ['GET', 'regions/*', 'staff'],
]
const API = '/api/admin/shopkit/'
const matches = (pattern: string, path: string) => {
  const a = pattern.split('/'), b = path.split('/')
  return a.length === b.length && a.every((part, i) => (part === '*' ? b[i] !== '' : part === b[i]))
}

/** What a request needs. Null: no rule, so limited staff are refused (the starter's own admin routes, `/mcp`, a new route). */
export function routeAccess(method: string, path: string): RouteAccess | null {
  if (!path.startsWith(API)) return null
  const rest = path.slice(API.length)
  return ROUTES.find(([methods, pattern]) => methods.split(' ').includes(method === 'HEAD' ? 'GET' : method) && matches(pattern, rest))?.[2] ?? null
}
export const routeAllowed = (access: Access, method: string, path: string) => {
  if (access.full) return true
  const need = routeAccess(method, path)
  return need === 'staff' || (Array.isArray(need) && can(access, ...need))
}

/** The one permission a payment action on an order needs (the route itself is open to any of the three). */
export const paymentPermission = (action: string): Permission =>
  action === 'reject' || action === 'expire' ? 'order.cancel' : ['refund', 'reject_refund', 'cancel_refund', 'refund_item', 'cancel_refund_item'].includes(action) ? 'order.refund' : 'order.payment'

/** An export needs the records' own view; the price file holds cost prices. */
export const exportPermissions = (kind: string): Permission[] =>
  kind === 'orders' ? ['order.view'] : kind === 'customers' ? ['customer.view'] : kind === 'prices' ? ['product.view', 'product.cost'] : kind === 'points' || kind === 'redemptions' ? ['point.view'] : kind === 'affiliate_transactions' ? ['affiliate.view'] : kind === 'affiliate_payouts' ? ['affiliate.payout'] : ['product.view']

// Pages by path, for the sidebar and the section tabs. A menu shows when one of its pages does.
const PAGES: Record<string, RouteAccess> = {
  '/admin': 'staff',
  '/admin/order/list': ['order.view'], '/admin/order/draft/list': ['order.create'], '/admin/order/abandoned': ['order.view'], '/admin/order/labels': ['order.settings'],
  '/admin/product/list': ['product.view'], '/admin/product/inventory': ['product.view'], '/admin/product/category/list': ['product.organize'],
  '/admin/product/catalog/list': ['product.organize'], '/admin/product/bundle/list': ['product.bundle'], '/admin/product/specs': ['product.organize'],
  '/admin/product/review': ['review.view'],
  '/admin/customer': ['customer.view'], '/admin/customer/redemption': ['point.view'],
  '/admin/affiliate/list': ['affiliate.view'], '/admin/affiliate/commission': ['affiliate.view'], '/admin/affiliate/payout': ['affiliate.payout'], '/admin/affiliate/program': ['affiliate.manage'],
  '/admin/reseller/list': ['reseller.manage'], '/admin/reseller/applications': ['reseller.manage'], '/admin/reseller/form': ['reseller.manage'],
  '/admin/discount': ['discount.view'],
  '/admin/po/list': ['po.view'], '/admin/po/report': ['po.report'],
  '/admin/report/sales': ['report.sales'], '/admin/report/stock': ['report.stock'], '/admin/report/email': ['report.email'],
  '/admin/design/page': ['design.pages'],
  '/admin/app/checkoutLinks': ['product.view'], '/admin/app/tracking': ['settings.marketing'], '/admin/app/googleShopping': ['settings.marketing'], '/admin/app/points': ['point.manage'], '/admin/app/balance': ['balance.view'], '/admin/app/affiliate': ['affiliate.manage'],
  '/admin/store/general': ['settings.general'], '/admin/store/payment': ['settings.payment'], '/admin/store/shipping': ['settings.shipping'],
  '/admin/store/email': ['design.templates'], '/admin/store/whatsapp': ['design.templates'],
}
/** The sidebar entries that stand for several pages, in tab order. */
const MENUS: Record<string, string[]> = {
  '/admin/order': ['/admin/order/list'],
  '/admin/product': ['/admin/product/list', '/admin/product/review'],
  '/admin/customer': ['/admin/customer', '/admin/customer/redemption', '/admin/affiliate/list'],
  '/admin/po': ['/admin/po/list', '/admin/po/report'],
  '/admin/reseller': ['/admin/reseller/list'],
  '/admin/report': ['/admin/report/sales', '/admin/report/stock', '/admin/report/email'],
  '/admin/design': ['/admin/design/page'],
  '/admin/app': ['/admin/app/checkoutLinks', '/admin/app/tracking', '/admin/app/googleShopping', '/admin/app/points', '/admin/app/balance', '/admin/app/affiliate'],
  '/admin/store': ['/admin/store/general', '/admin/store/payment', '/admin/store/shipping', '/admin/store/email', '/admin/store/whatsapp'],
}
// Dynamic sub-pages by pattern (`*` is one segment); checked after exact `PAGES` matches.
const PAGE_PATTERNS: [pattern: string, access: RouteAccess][] = [
  ['/admin/order/detail/*', ['order.view']],
  ['/admin/order/edit/*', ['order.edit']],
  ['/admin/order/fullfill/*', ['order.shipping']],
  ['/admin/order/return/*', ['order.shipping']],
  ['/admin/order/draft/new', ['order.create']],
  ['/admin/order/draft/edit/*', ['order.create']],
  ['/admin/product/new', ['product.create']],
  ['/admin/product/edit/*', ['product.view']],
  ['/admin/product/detail/*', ['report.sales']],
  ['/admin/product/bundle/*', ['product.bundle']],
  ['/admin/product/bundle/edit/*', ['product.bundle']],
  ['/admin/product/catalog/*', ['product.organize']],
  ['/admin/product/catalog/edit/*', ['product.organize']],
  ['/admin/customer/new', ['customer.edit']],
  ['/admin/customer/*/detail', ['customer.view']],
  ['/admin/customer/*/edit', ['customer.edit']],
  ['/admin/discount/new', ['discount.edit']],
  ['/admin/discount/edit/*', ['discount.view']],
  ['/admin/po/new', ['po.manage']],
  ['/admin/po/edit/*', ['po.view']],
  ['/admin/po/detail/*', ['po.view']],
  ['/admin/po/report/*', ['po.report']],
  ['/admin/design/page/new', ['design.pages']],
  ['/admin/design/page/edit/*', ['design.pages']],
  ['/admin/staff', 'full'],
  ['/admin/staff/*', 'full'],
]
/** Whether a page is open to this access; one not listed (Staf, Backup, Hak Akses) needs full access. */
export function pageAllowed(access: Access, path: string): boolean {
  if (access.full) return true
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
  const need = Object.hasOwn(PAGES, normalized)
    ? PAGES[normalized]!
    : PAGE_PATTERNS.find(([pattern]) => matches(pattern, normalized))?.[1]
  return need === 'staff' || (Array.isArray(need) && can(access, ...need))
}
/** The page a sidebar entry opens: its first open one, or null when none is. */
export const menuTarget = (access: Access, path: string): string | null =>
  access.full ? path : (MENUS[path] ?? [path]).find((page) => pageAllowed(access, page)) ?? null

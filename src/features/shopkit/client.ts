import { BadgePercent, Blocks, ChartColumn, ClipboardList, Home, KeyRound, Package, Palette, Plug, Settings, ShoppingBag, Tag, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { getPublicSettings } from '@/ui/site'
import { affiliateOpen, currentAccess, loadAccess, pointsOpen } from './access-client'
import { StorefrontLink } from './admin/StorefrontLink'
import { menuTarget } from './permissions'

/** A menu whose first page is closed to this staff account opens its first open one. */
const href = (path: string) => () => menuTarget(currentAccess(), path) ?? path

// The sidebar follows Berdu's menu order. Entries join as their pages are built (PLAN.md); sub-pages of a menu are
// tabs on its pages (SectionNav), like Berdu's second column.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Home', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/order', label: 'Order', icon: ShoppingBag, order: 10 },
    { area: 'admin', path: '/admin/customer', label: 'Pelanggan', icon: Users, order: 30, href: href('/admin/customer') },
    { area: 'admin', path: '/admin/reseller', label: 'Reseller', icon: BadgePercent, order: 31 },
    { area: 'admin', path: '/admin/product', label: 'Produk', icon: Package, order: 20, href: href('/admin/product') },
    { area: 'admin', path: '/admin/po', label: 'PO List', icon: ClipboardList, order: 35 },
    { area: 'admin', path: '/admin/discount', label: 'Diskon', icon: Tag, order: 40 },
    { area: 'admin', path: '/admin/report', label: 'Laporan', icon: ChartColumn, order: 50, href: href('/admin/report') },
    { area: 'admin', path: '/admin/design', label: 'Tampilan', icon: Palette, order: 60, href: href('/admin/design') },
    { area: 'admin', path: '/admin/app', label: 'Apps', icon: Blocks, order: 65, href: href('/admin/app') },
    { area: 'admin', path: '/admin/store', label: 'Pengaturan', icon: Settings, order: 70, href: href('/admin/store') },
    { area: 'admin', path: '/admin/staff', label: 'Hak Akses', icon: KeyRound, order: 11, group: 'Sistem' },
    // /app itself only sends admins back here, so its one page they use is linked from this sidebar.
    { area: 'admin', path: '/app/mcp', label: 'Koneksi MCP', icon: Plug, order: 95, group: 'Sistem' },
  ],
  header: { admin: StorefrontLink },
  session: async (user, area) => { if (area === 'admin' && user?.role === 'admin') await loadAccess() },
  navVisible: (_user, path) => {
    if (!path.startsWith('/admin')) return true
    const target = menuTarget(currentAccess(), path)
    if (target === null || (path === '/admin/po' && getPublicSettings()['shopkit.poList'] !== true)) return false
    // Staff who may open only Penukaran Hadiah, while points are off and no request waits.
    if (target === '/admin/customer/redemption' && !pointsOpen()) return false
    // Staff who may open only Afiliasi, while program is off and no members exist.
    if (target === '/admin/affiliate/list' && !affiliateOpen()) return false
    // Staff who may open only Ulasan, while the store takes no reviews.
    return target !== '/admin/product/review' || getPublicSettings()['shopkit.reviews'] === true
  },
})

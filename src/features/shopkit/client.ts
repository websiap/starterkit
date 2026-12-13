import { BadgePercent, ChartColumn, Home, Package, Palette, Settings, ShoppingBag, Tag, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// The sidebar follows Berdu's menu order. Entries join as their pages are built (PLAN.md); sub-pages of a menu are
// tabs on its pages (SectionNav), like Berdu's second column.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Home', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/order', label: 'Order', icon: ShoppingBag, order: 10 },
    { area: 'admin', path: '/admin/customer', label: 'Pelanggan', icon: Users, order: 30 },
    { area: 'admin', path: '/admin/reseller', label: 'Reseller', icon: BadgePercent, order: 31 },
    { area: 'admin', path: '/admin/product', label: 'Produk', icon: Package, order: 20 },
    { area: 'admin', path: '/admin/discount', label: 'Diskon', icon: Tag, order: 40 },
    { area: 'admin', path: '/admin/report/email', label: 'Laporan', icon: ChartColumn, order: 50 },
    { area: 'admin', path: '/admin/design/email', label: 'Tampilan', icon: Palette, order: 60 },
    { area: 'admin', path: '/admin/settings/general', label: 'Pengaturan', icon: Settings, order: 70 },
  ],
})

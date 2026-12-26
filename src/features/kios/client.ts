import { ChartColumn, Home, LayoutList, Package, Palette, Star, TicketPercent, Wallet } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// The sidebar follows the reference product's menu order (SPEC decision 8), in groups; the starter's pages
// sit under "Sistem" (src/project/config.ts).
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/halaman', label: 'Halaman Saya', icon: LayoutList, order: 1 },
    { area: 'admin', path: '/admin/tampilan', label: 'Tampilan', icon: Palette, order: 2 },
    { area: 'admin', path: '/admin/statistik', label: 'Statistik', icon: ChartColumn, order: 3 },
    { area: 'admin', path: '/admin/pesanan', label: 'Pesanan', icon: Package, order: 4, group: 'Penjualan' },
    { area: 'admin', path: '/admin/settings/payment', label: 'Pembayaran', icon: Wallet, order: 5, group: 'Penjualan' },
    { area: 'admin', path: '/admin/voucher', label: 'Voucher', icon: TicketPercent, order: 6, group: 'Penjualan' },
    { area: 'admin', path: '/admin/ulasan', label: 'Ulasan', icon: Star, order: 7, group: 'Penjualan' },
  ],
})

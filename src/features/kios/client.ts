import { Home, LayoutList, Package, Palette, TicketPercent, Wallet } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// The sidebar follows the reference product's menu order (SPEC decision 8). Entries join as their pages are built.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/halaman', label: 'Halaman Saya', icon: LayoutList, order: 1 },
    { area: 'admin', path: '/admin/tampilan', label: 'Tampilan', icon: Palette, order: 2 },
    // Statistik (order 3) arrives in phase 8.
    { area: 'admin', path: '/admin/pesanan', label: 'Pesanan', icon: Package, order: 4 },
    { area: 'admin', path: '/admin/settings/payment', label: 'Pembayaran', icon: Wallet, order: 5 },
    { area: 'admin', path: '/admin/voucher', label: 'Voucher', icon: TicketPercent, order: 6, group: 'Pemasaran' },
  ],
})

import { BookOpen, ChartColumn, History, Home, Receipt, SlidersHorizontal, Ticket } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// `home` is disabled and the areas are combined (src/project/config.ts): Beranda (the donation summary) is /app for
// everyone, the infaq pages sit under "Pengelolaan" before the starter's Pengguna (10). /admin shows Beranda too.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/transaksi', label: 'Transaksi', icon: Receipt, order: 1 },
    { area: 'admin', path: '/admin/laporan', label: 'Laporan', icon: ChartColumn, order: 2 },
    { area: 'admin', path: '/admin/materi', label: 'Materi & link', icon: BookOpen, order: 3 },
    { area: 'admin', path: '/admin/voucher', label: 'Voucher', icon: Ticket, order: 4 },
    { area: 'admin', path: '/admin/audit', label: 'Audit log', icon: History, order: 5 },
    { area: 'admin', path: '/admin/pengaturan', label: 'Pengaturan Infaq', icon: SlidersHorizontal, order: 6 },
  ],
})

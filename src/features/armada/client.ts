import { BarChart3, CalendarDays, CalendarPlus, Car, ClipboardCheck, ClipboardList, Home } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { Bell } from './app/Bell'

export default defineClient({
  // Areas are combined, so this shows on the admin pages too.
  header: { app: Bell },
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/pesan', label: 'Pesan Mobil', shortLabel: 'Pesan', icon: CalendarPlus, order: 1 },
    { area: 'app', path: '/app/pesanan', label: 'Pesanan Saya', shortLabel: 'Pesanan', icon: ClipboardList, order: 2 },
    { area: 'app', path: '/app/kalender', label: 'Kalender', icon: CalendarDays, order: 3 },
    { area: 'admin', path: '/admin/pesanan', label: 'Semua Pesanan', icon: ClipboardCheck, order: 4 },
    { area: 'admin', path: '/admin/mobil', label: 'Mobil', icon: Car, order: 5 },
    { area: 'admin', path: '/admin/laporan', label: 'Laporan', icon: BarChart3, order: 6 },
  ],
})

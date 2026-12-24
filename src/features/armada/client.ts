import { CalendarDays, CalendarPlus, Car, ClipboardCheck, ClipboardList, Home } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/pesan', label: 'Pesan Mobil', shortLabel: 'Pesan', icon: CalendarPlus, order: 1 },
    { area: 'app', path: '/app/pesanan', label: 'Pesanan Saya', shortLabel: 'Pesanan', icon: ClipboardList, order: 2 },
    { area: 'app', path: '/app/kalender', label: 'Kalender', icon: CalendarDays, order: 3 },
    { area: 'admin', path: '/admin/pesanan', label: 'Semua Pesanan', icon: ClipboardCheck, order: 4 },
    { area: 'admin', path: '/admin/mobil', label: 'Mobil', icon: Car, order: 5 },
  ],
})

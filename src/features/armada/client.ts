import { BarChart3, CalendarDays, CalendarPlus, Car, ClipboardCheck, ClipboardList, Home, Users } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'
import { Bell } from './app/Bell'

// The admins' daily pages sit in /app too, so moving between them and the employees' pages never loads the page anew.
const management = { area: 'app', group: 'Pengelolaan', visible: (user: AuthUser) => user.role === 'admin' } as const

export default defineClient({
  // Areas are combined, so this shows on the admin pages too.
  header: { app: Bell },
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/pesan', label: 'Pesan Mobil', shortLabel: 'Pesan', icon: CalendarPlus, order: 1 },
    { area: 'app', path: '/app/pesanan', label: 'Pesanan Saya', shortLabel: 'Pesanan', icon: ClipboardList, order: 2 },
    { area: 'app', path: '/app/kalender', label: 'Kalender', icon: CalendarDays, order: 3 },
    { ...management, path: '/app/semua-pesanan', label: 'Semua Pesanan', icon: ClipboardCheck, order: 4 },
    { ...management, path: '/app/mobil', label: 'Mobil', icon: Car, order: 5 },
    { ...management, path: '/app/pengguna', label: 'Pengguna', icon: Users, order: 6 },
    { ...management, path: '/app/laporan', label: 'Laporan', icon: BarChart3, order: 7 },
  ],
})

/** @jsxImportSource react */
import { CalendarOff, ClipboardList, Clock, IdCard, LayoutDashboard, MapPin, Settings, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/reports', label: 'Laporan', icon: ClipboardList },
    { path: '/admin/employees', label: 'Karyawan', icon: IdCard },
    { path: '/admin/shifts', label: 'Shift', icon: Clock },
    { path: '/admin/leave', label: 'Izin', icon: CalendarOff },
    { path: '/admin/locations', label: 'Lokasi', icon: MapPin },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

/** @jsxImportSource react */
import { CalendarDays, CalendarOff, ClipboardList, Clock, DatabaseBackup, IdCard, LayoutDashboard, MapPin, Settings, Timer, Users } from 'lucide-react'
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
    { path: '/admin/holidays', label: 'Hari libur', icon: CalendarDays },
    { path: '/admin/overtime', label: 'Lembur', icon: Timer },
    { path: '/admin/leave', label: 'Izin', icon: CalendarOff },
    { path: '/admin/locations', label: 'Lokasi', icon: MapPin },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
    { path: '/admin/backup', label: 'Backup', icon: DatabaseBackup },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

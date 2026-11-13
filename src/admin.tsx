/** @jsxImportSource react */
import { DatabaseBackup, LayoutDashboard, Nfc, Settings, Store, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/businesses', label: 'Semua Bisnis', icon: Store },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/nfc-write', label: 'Tulis NFC', icon: Nfc },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
    { path: '/admin/backup', label: 'Backup', icon: DatabaseBackup },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

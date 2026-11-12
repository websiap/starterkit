/** @jsxImportSource react */
import { LayoutDashboard, Nfc, Printer, Settings, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/nfc-write', label: 'Tulis NFC', icon: Nfc },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

/** @jsxImportSource react */
import { DatabaseBackup, LayoutDashboard, Settings, Store, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/resto', label: 'Perusahaan restoran', icon: Store },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
    { path: '/admin/backup', label: 'Backup', icon: DatabaseBackup },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

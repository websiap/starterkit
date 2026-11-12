/** @jsxImportSource react */
import { BookOpen, LayoutDashboard, Plug, Receipt, Settings, Store, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'
import { startLive } from '@/features/live/app/live'

startLive()

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/merchants', label: 'Merchant', icon: Store },
    { path: '/admin/invoices', label: 'Tagihan', icon: Receipt },
    { path: '/admin/connection', label: 'Koneksi GoBiz', icon: Plug },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
  ],
  links: [{ href: '/panduan', label: 'Panduan API', icon: BookOpen }],
  routes,
})

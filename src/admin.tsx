/** @jsxImportSource react */
import { LayoutDashboard, Users, BookOpen } from 'lucide-react'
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
    { path: '/admin/users', label: 'Pengguna', icon: Users },
  ],
  links: [{ href: '/panduan', label: 'Panduan API', icon: BookOpen }],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

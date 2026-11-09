/** @jsxImportSource react */
import { Home, Store, BookOpen } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'
import { startLive } from '@/features/live/app/live'

startLive()

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Beranda', icon: Home },
    { path: '/app/merchants', label: 'Merchant', icon: Store },
  ],
  links: [{ href: '/panduan', label: 'Panduan API', icon: BookOpen }],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

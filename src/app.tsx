/** @jsxImportSource react */
import { Home, BookOpen } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Beranda', icon: Home },
  ],
  links: [{ href: '/panduan', label: 'Panduan API', icon: BookOpen }],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

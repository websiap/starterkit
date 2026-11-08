/** @jsxImportSource react */
import { Home, Store } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Beranda', icon: Home },
    { path: '/app/merchants', label: 'Merchant', icon: Store },
  ],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

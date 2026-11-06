/** @jsxImportSource react */
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Beranda', icon: '◫' },
    { path: '/app/notes', label: 'Catatan', icon: '▤' },
  ],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

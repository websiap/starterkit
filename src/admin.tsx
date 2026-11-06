/** @jsxImportSource react */
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: '◫' },
    { path: '/admin/users', label: 'Pengguna', icon: '○' },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes,
})

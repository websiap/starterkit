/** @jsxImportSource react */
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'
import { withCmsData } from '@/admin/cms'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: '◫' },
    { path: '/admin/posts', label: 'Artikel', icon: '▤' },
    { path: '/admin/pages', label: 'Page', icon: '▧' },
    { path: '/admin/categories', label: 'Kategori', icon: '▦' },
    { path: '/admin/users', label: 'Pengguna', icon: '○' },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes: withCmsData(routes),
})

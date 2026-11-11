/** @jsxImportSource react */
import { FileText, Home, Store } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'
import ActiveOutlet from '@/features/resto/app/ActiveOutlet'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Beranda', icon: Home },
    { path: '/app/notes', label: 'Catatan', icon: FileText },
    { path: '/app/resto', label: 'Restoran', icon: Store },
  ],
  header: ActiveOutlet,
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

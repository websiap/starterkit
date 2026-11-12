/** @jsxImportSource react */
import { Home, Plus, QrCode } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Bisnis', icon: Home },
    { path: '/app/businesses/new', label: 'Tambah Bisnis', icon: Plus },
    { path: '/app/scan', label: 'Scan QR', icon: QrCode },
  ],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

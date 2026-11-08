/** @jsxImportSource react */
import { History, MapPinCheck } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  layout: 'bottom-nav',
  nav: [
    { path: '/app', label: 'Absen', icon: MapPinCheck },
    { path: '/app/attendance', label: 'Riwayat', icon: History },
  ],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

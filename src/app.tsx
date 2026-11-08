/** @jsxImportSource react */
import { FileText, History, MapPinCheck } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  nav: [
    { path: '/app', label: 'Absen', icon: MapPinCheck },
    { path: '/app/attendance', label: 'Riwayat', icon: History },
    { path: '/app/notes', label: 'Catatan', icon: FileText },
  ],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

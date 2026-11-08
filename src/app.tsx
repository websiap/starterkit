/** @jsxImportSource react */
import { FileText, History, MapPinCheck, ScanFace, Timer } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Aplikasi',
  layout: 'bottom-nav',
  nav: [
    { path: '/app', label: 'Absen', icon: MapPinCheck },
    { path: '/app/attendance', label: 'Riwayat', icon: History },
    { path: '/app/overtime', label: 'Lembur', icon: Timer },
    { path: '/app/leave', label: 'Izin', icon: FileText },
  ],
  menu: [{ path: '/app/face', label: 'Wajah saya', icon: ScanFace }],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

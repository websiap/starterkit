import { BookOpen, Home, Plug, Receipt, Store } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { startLive } from './live/app/live'

// `home` is disabled (src/project/config.ts): Beranda is /admin and the bridge's pages sit before the starter's Pengguna (10).
// /app is only a note for accounts that are not admins, so it has no entry; admins who open it are sent on to /admin.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/merchants', label: 'Merchant', icon: Store, order: 1, group: 'Pembayaran' },
    { area: 'admin', path: '/admin/invoices', label: 'Tagihan', icon: Receipt, order: 2, group: 'Pembayaran' },
    { area: 'admin', path: '/admin/connection', label: 'Koneksi GoBiz', icon: Plug, order: 3, group: 'Pembayaran' },
  ],
  links: [{ area: 'admin', href: '/panduan', label: 'Panduan API', icon: BookOpen }],
  // Admins (the bridge's owners) get change notices and live in /admin: an admin who opens /app (an old bookmark) goes there.
  session: (user, area) => {
    if (user?.role !== 'admin') return
    if (area === 'app') window.location.replace('/admin')
    else startLive()
  },
})

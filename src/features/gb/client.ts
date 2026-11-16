import { BookOpen, Home, Plug, Receipt, Store } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { startLive } from './live/app/live'

// `home` is disabled and the areas are combined (src/project/config.ts): Beranda is /app for everyone, and the bridge's
// admin pages sit under "Pengelolaan" before the starter's Pengguna (10). /admin shows Beranda too, so it has no entry.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/merchants', label: 'Merchant', icon: Store, order: 1 },
    { area: 'admin', path: '/admin/invoices', label: 'Tagihan', icon: Receipt, order: 2 },
    { area: 'admin', path: '/admin/connection', label: 'Koneksi GoBiz', icon: Plug, order: 3 },
  ],
  links: [{ area: 'app', href: '/panduan', label: 'Panduan API', icon: BookOpen }],
  // Change notices for admins (the bridge's owners), in both bundles.
  session: (user) => { if (user?.role === 'admin') startLive() },
})

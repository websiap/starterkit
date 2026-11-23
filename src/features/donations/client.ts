import { BarChart3, Building2, Globe, HandCoins, Home, Megaphone } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// Combined areas: the /app entries (the whole team) come first, then the admin's. Ungrouped /admin entries sit under
// the starter's "Pengelolaan" with Pengguna (10), Pengaturan (80) and Backup (90).
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/donasi', label: 'Donasi', icon: HandCoins, order: 1 },
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: BarChart3, order: 2 },
    { area: 'admin', path: '/admin/kampanye', label: 'Kampanye', icon: Megaphone, order: 1 },
    { area: 'admin', path: '/admin/pembayaran', label: 'Pembayaran', icon: Building2, order: 2 },
  ],
  // The public site, from every team page: a page outside the SPA, so the starter lists it in the sidebar and opens it in
  // a new tab (combined areas: `app` links show on /admin too).
  links: [{ area: 'app', href: '/', label: 'Lihat situs', icon: Globe }],
})

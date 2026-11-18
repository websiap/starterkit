import { Home, LayoutGrid, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import Layout from './app/Layout'

// The /app area is the plugin's own layout (rooms in the sidebar, a bottom navigation on phones). Pengelolaan's pages
// keep the starter's layout, whose "Menu" leads back to the app; Anggota is the plugin's.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/ruang', label: 'Semua ruang', icon: LayoutGrid, order: 10 },
    { area: 'admin', path: '/admin/anggota', label: 'Anggota', icon: Users, order: 10 },
  ],
  layout: { app: Layout },
})

import { Home, LayoutDashboard, ShieldCheck } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin', label: 'Ringkasan', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/org', label: 'Peran & Grup', icon: ShieldCheck, order: 15 },
  ],
})

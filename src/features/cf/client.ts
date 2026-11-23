import { History, KeyRound, LayoutDashboard } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// Sidebar of the one admin (areas `combined`). Product plugins add their own entries under the "Cloudflare" group.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Ringkasan', icon: LayoutDashboard, order: 0, group: 'Cloudflare' },
    { area: 'admin', path: '/admin/akun', label: 'Akun & token', icon: KeyRound, order: 50 },
    { area: 'admin', path: '/admin/aktivitas', label: 'Aktivitas', icon: History, order: 60, group: 'Cloudflare' },
  ],
})

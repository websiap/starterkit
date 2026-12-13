import { Bot, LayoutDashboard } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Ringkasan', icon: LayoutDashboard, order: 10 },
    { area: 'app', path: '/app/agent', label: 'Agen Saya', icon: Bot, order: 50, group: 'Agen & Otomasi' },
  ],
})

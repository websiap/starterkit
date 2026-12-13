import { LayoutDashboard } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Ringkasan', icon: LayoutDashboard, order: 10 },
  ],
})

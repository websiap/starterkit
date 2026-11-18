import { CalendarDays, LayoutDashboard } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Dasbor', icon: LayoutDashboard, order: 0 },
    { area: 'app', path: '/app/acara', label: 'Acara', icon: CalendarDays, order: 10 },
  ],
})

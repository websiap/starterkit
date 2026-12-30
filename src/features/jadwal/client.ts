import { CalendarDays } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Jadwal', icon: CalendarDays, order: 0 },
  ],
})

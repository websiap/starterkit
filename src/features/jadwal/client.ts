import { CalendarDays, LayoutGrid, ListChecks } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Susun jadwal', icon: ListChecks, order: 0, visible: user => user.role === 'admin' },
    { area: 'app', path: '/app/papan', label: 'Papan', icon: LayoutGrid, order: 1, visible: user => user.role === 'admin' },
    { area: 'app', path: '/app/jadwal', label: 'Jadwal', icon: CalendarDays, order: 2 },
  ],
})

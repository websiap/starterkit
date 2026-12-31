import { ListChecks } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Susun jadwal', icon: ListChecks, order: 0 },
  ],
})

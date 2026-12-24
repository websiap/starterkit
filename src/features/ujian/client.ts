import { Library, MonitorPlay } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Pengawasan', icon: MonitorPlay, order: 0 },
    { area: 'app', path: '/app/soal', label: 'Bank soal', icon: Library, order: 10 },
  ],
})

import { Cable, Settings2 } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/apis', label: 'API', icon: Cable, order: 0, visible: user => user.role === 'admin' },
    { area: 'admin', path: '/admin/sheetapi/google', label: 'Pengaturan Google', icon: Settings2, order: 120 },
  ],
  commands: [
    { id: 'sheetapi.apis', area: 'app', label: 'Kelola API', icon: Cable, href: '/app/apis', role: 'admin' },
    { id: 'sheetapi.google', area: 'admin', label: 'Pengaturan Google', icon: Settings2, href: '/admin/sheetapi/google', role: 'admin' },
  ],
})

import { Server } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/servers', label: 'Server', icon: Server, order: 20 },
  ],
})

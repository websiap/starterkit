import { Server } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'app', path: '/app/servers', label: 'Server', icon: Server, order: 5 }],
})

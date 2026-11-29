import { Plug } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/mcp', label: 'Koneksi MCP', icon: Plug, order: 70 },
  ],
})

import { Database, Plug } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Data wilayah', icon: Database, order: 0 },
    // /app itself only sends admins back here, so its one page they use is linked from this sidebar.
    { area: 'admin', path: '/app/mcp', label: 'Koneksi MCP', icon: Plug, order: 95 },
  ],
})

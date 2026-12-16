import { Plug } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { getPublicSettings } from '@/ui/site'
import { t } from '@/locale'

export default defineClient({
  nav: [
    // Hidden from members while MCP is for admins only (`mcp.access`); their grants are paused, not revoked.
    { area: 'app', path: '/app/mcp', label: t('Koneksi MCP'), icon: Plug, order: 70, visible: user => user.role === 'admin' || getPublicSettings()['mcp.access'] !== 'admin' },
  ],
})

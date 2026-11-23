import { Cable } from 'lucide-react'
import { registerOverviewTab } from '@/features/cf/admin/tabs'
import { defineClient } from '@/ui/pages'
import HostnamesTab from './admin/HostnamesTab'

// The overview's first tab: every ingress hostname, with the status check.
registerOverviewTab({ id: 'hostname', label: 'Hostname tunnel', icon: Cable, order: 10, Component: HostnamesTab })

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/tunnel', label: 'Tunnel', icon: Cable, order: 21, group: 'Cloudflare' }],
})

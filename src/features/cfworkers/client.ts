import { Cpu } from 'lucide-react'
import { registerOverviewTab } from '@/features/cf/admin/tabs'
import { defineClient } from '@/ui/pages'
import WorkersTab from './admin/WorkersTab'

registerOverviewTab({ id: 'workers', label: 'Workers', icon: Cpu, order: 30, Component: WorkersTab })

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/workers', label: 'Workers', icon: Cpu, order: 22, group: 'Cloudflare' }],
})

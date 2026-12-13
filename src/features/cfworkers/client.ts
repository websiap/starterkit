import { Cpu } from 'lucide-react'
import { shortAccountName } from '@/features/cf/admin/shared'
import { registerOverviewTab } from '@/features/cf/admin/tabs'
import type { WorkersPage } from '@/features/cfworkers/contract'
import { defineClient } from '@/ui/pages'
import { queryClient } from '@/ui/shared'
import WorkersTab, { useWorkersCount } from './admin/WorkersTab'
import { workerText } from './admin/WorkerTable'

registerOverviewTab({ id: 'workers', label: 'Workers', icon: Cpu, order: 30, Component: WorkersTab, useCount: useWorkersCount })

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/workers', label: 'Workers', icon: Cpu, order: 22, group: 'Cloudflare' }],
  search: async (query, area) => {
    if (area !== 'admin') return []
    const page = await queryClient.fetchQuery<WorkersPage>({ queryKey: ['/api/admin/cfworkers'], staleTime: 60_000 })
    const q = query.trim().toLowerCase()
    return page.workers
      .filter((w) => workerText(w).includes(q))
      .slice(0, 6)
      .map((w) => ({
        id: `${w.account_id}/${w.name}`,
        label: w.name,
        description: [shortAccountName(w.account_name), ...w.domains.slice(0, 2)].join(' · '),
        group: 'Workers',
        href: `/admin/workers?worker=${encodeURIComponent(`${w.account_id}/${w.name}`)}`,
        icon: Cpu,
      }))
  },
})

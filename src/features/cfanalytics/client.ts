import { BarChart3 } from 'lucide-react'
import { shortAccountName } from '@/features/cf/admin/shared'
import { registerWorkerSection } from '@/features/cf/admin/tabs'
import type { AnalyticsPage } from '@/features/cfanalytics/contract'
import { defineClient } from '@/ui/pages'
import { queryClient } from '@/ui/shared'
import { formatInt, WorkerUsageSection } from './admin/UsageView'

registerWorkerSection({ id: 'analytics', order: 10, Component: WorkerUsageSection })

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/analytics', label: 'Analytics', icon: BarChart3, order: 25, group: 'Cloudflare' }],
  search: async (query, area) => {
    if (area !== 'admin') return []
    const page = await queryClient.fetchQuery<AnalyticsPage>({ queryKey: ['/api/admin/cfanalytics'], staleTime: 60_000 })
    const q = query.trim().toLowerCase()
    return page.accounts
      .filter((a) => `${a.name} ${a.report?.workers.map((w) => w.name).join(' ') ?? ''}`.toLowerCase().includes(q))
      .slice(0, 5)
      .map((a) => ({
        id: a.account_id,
        label: `Analytics · ${shortAccountName(a.name)}`,
        description: a.report ? `${Math.round(a.max_share * 100)}% kuota · ${formatInt(a.report.daily.workerRequests)} req hari ini` : a.canRead ? 'Belum disinkronkan' : 'Kurang izin Account Analytics',
        group: 'Analytics',
        href: `/admin/analytics?account=${a.account_id}`,
        icon: BarChart3,
      }))
  },
})

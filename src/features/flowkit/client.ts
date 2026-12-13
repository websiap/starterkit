import { Database, History, KeyRound, Plus, Workflow } from 'lucide-react'
import type { Flow } from '@/features/flowkit/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/flows', label: 'Alur', icon: Workflow, order: 10 },
    { area: 'app', path: '/app/executions', label: 'Riwayat', icon: History, order: 20 },
    { area: 'app', path: '/app/connections', label: 'Koneksi', icon: KeyRound, order: 30 },
    { area: 'app', path: '/app/datastore', label: 'Datastore', icon: Database, order: 40 },
  ],
  commands: [
    { id: 'flowkit.flows', area: 'app', label: 'Buka daftar alur', keywords: ['workflow', 'automation'], icon: Workflow, href: '/app/flows' },
    { id: 'flowkit.executions', area: 'app', label: 'Lihat riwayat eksekusi', keywords: ['log', 'history', 'run'], icon: History, href: '/app/executions' },
    { id: 'flowkit.connections', area: 'app', label: 'Kelola koneksi aplikasi', keywords: ['credential', 'api key', 'secret'], icon: KeyRound, href: '/app/connections' },
    { id: 'flowkit.datastore', area: 'app', label: 'Buka datastore', keywords: ['kv', 'storage'], icon: Database, href: '/app/datastore' },
  ],
  search: async (query, area) => {
    if (area !== 'app') return []
    const q = query.toLowerCase()
    const { flows } = await request<{ flows: Flow[] }>('/api/flowkit/flows')
    return flows
      .filter((flow) => flow.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map((flow) => ({
        id: String(flow.id),
        label: flow.name,
        description: flow.status === 'active' ? 'Aktif' : flow.status === 'paused' ? 'Dijeda' : 'Draf',
        group: 'Alur',
        href: `/app/flows/${flow.id}`,
        icon: flow.status === 'active' ? Workflow : Plus,
      }))
  },
})

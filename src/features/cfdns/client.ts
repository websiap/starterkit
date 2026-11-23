import { Globe } from 'lucide-react'
import type { DnsZone, RecordHit } from '@/features/cfdns/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/dns', label: 'DNS', icon: Globe, order: 20, group: 'Cloudflare' }],
  // The command palette finds domains and records (from the snapshot).
  search: async (query, area) => {
    if (area !== 'admin') return []
    const [zones, records] = await Promise.all([
      request<DnsZone[]>('/api/admin/cfdns/zones'),
      request<RecordHit[]>(`/api/admin/cfdns/search?q=${encodeURIComponent(query)}`),
    ])
    const q = query.toLowerCase()
    return [
      ...zones.filter((z) => z.name.includes(q)).slice(0, 5).map((z) => ({ id: z.zone_id, label: z.name, description: z.account_name, group: 'Domain', href: `/admin/dns/${z.account_id}/${z.zone_id}`, icon: Globe })),
      ...records.slice(0, 6).map((r) => ({ id: r.record_id, label: r.name, description: `${r.type} → ${r.content}`, group: 'Record DNS', href: `/admin/dns/${r.account_id}/${r.zone_id}?q=${encodeURIComponent(r.name)}` })),
    ]
  },
})

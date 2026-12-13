import { Globe, Search } from 'lucide-react'
import { rankDomainMatch, shortAccountName } from '@/features/cf/admin/shared'
import { registerOverviewTab } from '@/features/cf/admin/tabs'
import type { DnsZone, RecordHit } from '@/features/cfdns/contract'
import { defineClient } from '@/ui/pages'
import { queryClient, request } from '@/ui/shared'
import RecordDnsTab, { useRecordDnsCount } from './admin/RecordDnsTab'

registerOverviewTab({
  id: 'records',
  label: 'Record DNS',
  icon: Search,
  order: 25,
  Component: RecordDnsTab,
  useCount: useRecordDnsCount,
  visible: ({ q }) => q.trim().length >= 2,
})

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/dns', label: 'DNS', icon: Globe, order: 20, group: 'Cloudflare' }],
  // The command palette finds domains (relevance-ranked) and records (from the snapshot).
  search: async (query, area) => {
    if (area !== 'admin') return []
    const [zones, records] = await Promise.all([
      queryClient.fetchQuery<DnsZone[]>({ queryKey: ['/api/admin/cfdns/zones'], staleTime: 60_000 }),
      request<RecordHit[]>(`/api/admin/cfdns/search?q=${encodeURIComponent(query)}`),
    ])
    const matchedZones = zones
      .map((z) => ({ z, rank: rankDomainMatch(z.name, query) }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.z.name.localeCompare(b.z.name))
      .slice(0, 6)
      .map(({ z }) => ({
        id: z.zone_id,
        label: z.name,
        description: `${shortAccountName(z.account_name)} · ${z.records} record`,
        group: 'Domain',
        href: `/admin/dns?zone=${z.zone_id}`,
        icon: Globe,
      }))
    const matchedRecords = records.slice(0, 6).map((r) => ({
      id: r.record_id,
      label: r.name,
      description: `${r.type} → ${r.content}`,
      group: 'Record DNS',
      href: `/admin/dns?zone=${r.zone_id}&q=${encodeURIComponent(r.name)}`,
    }))
    return [...matchedZones, ...matchedRecords]
  },
})

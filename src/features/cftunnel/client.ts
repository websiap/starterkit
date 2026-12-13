import { Cable } from 'lucide-react'
import { rankDomainMatch, shortAccountName } from '@/features/cf/admin/shared'
import { registerOverviewTab } from '@/features/cf/admin/tabs'
import type { HostnameRow, Tunnel } from '@/features/cftunnel/contract'
import { defineClient } from '@/ui/pages'
import { queryClient } from '@/ui/shared'
import HostnamesTab, { useHostnameCount } from './admin/HostnamesTab'

// The overview's first tab: every ingress hostname, with the status check.
registerOverviewTab({ id: 'hostname', label: 'Hostname tunnel', icon: Cable, order: 10, Component: HostnamesTab, useCount: useHostnameCount })

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/tunnel', label: 'Tunnel', icon: Cable, order: 21, group: 'Cloudflare' }],
  search: async (query, area) => {
    if (area !== 'admin') return []
    const [tunnels, hostnames] = await Promise.all([
      queryClient.fetchQuery<Tunnel[]>({ queryKey: ['/api/admin/cftunnel/tunnels'], staleTime: 60_000 }),
      queryClient.fetchQuery<HostnameRow[]>({ queryKey: ['/api/admin/cftunnel/hostnames'], staleTime: 60_000 }),
    ])
    const q = query.trim().toLowerCase()
    const matchedTunnels = tunnels
      .filter((t) => `${t.name} ${t.tunnel_id} ${t.account_name}`.toLowerCase().includes(q))
      .slice(0, 5)
      .map((t) => ({
        id: t.tunnel_id,
        label: t.name,
        description: `${shortAccountName(t.account_name)} · ${t.routes} route`,
        group: 'Tunnel',
        href: `/admin/tunnel/${t.account_id}/${t.tunnel_id}`,
        icon: Cable,
      }))
    const matchedHosts = hostnames
      .map((h) => ({ h, rank: rankDomainMatch(h.hostname, q) }))
      .filter(({ h, rank }) => rank >= 0 || `${h.path} ${h.service}`.toLowerCase().includes(q))
      .sort((a, b) => (a.rank < 0 ? 4 : a.rank) - (b.rank < 0 ? 4 : b.rank) || a.h.hostname.localeCompare(b.h.hostname))
      .slice(0, 5)
      .map(({ h }) => ({
        id: `${h.tunnel_id}|${h.hostname}|${h.path}`,
        label: `${h.hostname}${h.path}`,
        description: `${h.service} · ${h.tunnel_name}`,
        group: 'Hostname tunnel',
        href: `/admin/tunnel/${h.account_id}/${h.tunnel_id}`,
        icon: Cable,
      }))
    return [...matchedTunnels, ...matchedHosts]
  },
})

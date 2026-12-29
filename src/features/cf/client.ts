import { History, KeyRound, LayoutDashboard } from 'lucide-react'
import BackupNote from '@/features/cf/admin/BackupNote'
import { shortAccountName } from '@/features/cf/admin/shared'
import type { Token } from '@/features/cf/contract'
import { defineClient } from '@/ui/pages'
import { queryClient } from '@/ui/shared'

// Sidebar of the one admin (areas `combined`). Product plugins add their own entries under the "Cloudflare" group.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Ringkasan', icon: LayoutDashboard, order: 0, group: 'Cloudflare' },
    { area: 'admin', path: '/admin/akun', label: 'Akun & token', icon: KeyRound, order: 50, group: 'Cloudflare' },
    { area: 'admin', path: '/admin/aktivitas', label: 'Aktivitas', icon: History, order: 60, group: 'Cloudflare' },
  ],
  backupNote: BackupNote,
  search: async (query, area) => {
    if (area !== 'admin') return []
    const tokens = await queryClient.fetchQuery<Token[]>({ queryKey: ['/api/admin/cf/tokens'], staleTime: 60_000 })
    const q = query.trim().toLowerCase()
    return tokens
      .filter((t) => `${t.label} ${t.last4} ${t.accounts.map((a) => `${a.name} ${a.account_id}`).join(' ')}`.toLowerCase().includes(q))
      .slice(0, 5)
      .map((t) => ({
        id: String(t.id),
        label: t.label,
        description: `${t.accounts.map((a) => shortAccountName(a.name, t.label)).join(', ')} · ••••${t.last4}`,
        group: 'Akun & token',
        href: `/admin/akun#token-${t.id}`,
        icon: KeyRound,
      }))
  },
})

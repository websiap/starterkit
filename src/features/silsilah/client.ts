import { ArrowLeftRight, Copy, History, Network, ShieldCheck, UsersRound } from 'lucide-react'
import type { ListPage } from '@/features/list/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { PersonListRow } from './contract'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Pohon', icon: Network, order: 0 },
    { area: 'app', path: '/app/orang', label: 'Orang', icon: UsersRound, order: 10 },
    { area: 'app', path: '/app/riwayat', label: 'Riwayat', icon: History, order: 20 },
    { area: 'app', path: '/app/duplikat', label: 'Duplikat', icon: Copy, order: 22 },
    { area: 'app', path: '/app/impor-ekspor', label: 'Impor & ekspor', icon: ArrowLeftRight, order: 25 },
    { area: 'app', path: '/app/anggota', label: 'Anggota', icon: ShieldCheck, order: 30, visible: (user) => user.role === 'admin' },
  ],
  // The command palette (Ctrl/⌘+K) finds people by name and opens them on the tree.
  search: async (query, area) => {
    if (area !== 'app') return []
    const page = await request<ListPage<PersonListRow>>(`/api/silsilah/people?${new URLSearchParams({ q: query, size: '6' })}`)
    return page.items.map((person) => ({ id: person.id, label: person.name, description: person.birth_date ? `Lahir ${person.birth_date.slice(0, 4)}` : undefined, group: 'Orang', href: `/app?orang=${person.id}`, icon: UsersRound }))
  },
})

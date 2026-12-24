import { ArrowLeftRight, Copy, History, Network, ShieldCheck, UsersRound } from 'lucide-react'
import type { ListPage } from '@/features/list/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { PersonListRow } from './contract'
import BackupNote from './app/BackupNote'
import { clearOfflineData, offlineUser, rememberUser, startOffline } from './app/offline'

export default defineClient({
  backupNote: BackupNote,
  nav: [
    { area: 'app', path: '/app', label: 'Pohon', icon: Network, order: 0 },
    { area: 'app', path: '/app/orang', label: 'Orang', icon: UsersRound, order: 10 },
    { area: 'app', path: '/app/riwayat', label: 'Riwayat', icon: History, order: 20 },
    { area: 'app', path: '/app/duplikat', label: 'Duplikat', icon: Copy, order: 22 },
    { area: 'app', path: '/app/impor-ekspor', label: 'Impor & ekspor', icon: ArrowLeftRight, order: 25 },
    { area: 'app', path: '/app/anggota', label: 'Anggota', icon: ShieldCheck, order: 30, visible: (user) => user.role === 'admin' },
  ],
  // Offline reading: the worker keeps the shell and the last data; a signed-in user is remembered for an offline start.
  start: () => startOffline(),
  session: (user) => rememberUser(user),
  offlineUser: () => offlineUser(),
  logout: async (_user, next) => {
    const done = await next()
    if (done) await clearOfflineData()
    return done
  },
  // The command palette (Ctrl/⌘+K) finds people by name and opens them on the tree.
  search: async (query, area) => {
    if (area !== 'app') return []
    const page = await request<ListPage<PersonListRow>>(`/api/silsilah/people?${new URLSearchParams({ q: query, size: '6' })}`)
    return page.items.map((person) => ({ id: person.id, label: person.name, description: person.birth_date ? `Lahir ${person.birth_date.slice(0, 4)}` : undefined, group: 'Orang', href: `/app?orang=${person.id}`, icon: UsersRound }))
  },
})

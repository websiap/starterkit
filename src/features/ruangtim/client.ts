import { Activity, BarChart3, Calendar, CalendarPlus, CircleCheckBig, FilePlus, Home, ImageUp, LayoutGrid, Undo2, Mail, Megaphone, Search, SquarePlus, UserPlus, Users } from 'lucide-react'
import { defineClient, type SearchResult } from '@/ui/pages'
import { can } from './access'
import { SEARCH_KIND_LABELS, type SearchPage } from './contract-search'
import Layout from './app/Layout'
import { undoLast } from './app/feedback'
import { cachedMe, primeMe } from './app/me'
import { endSession, keepDataWhenOffline, offlineSession, rememberSession, startOffline, translateNetworkErrors } from './app/offline'

// Both areas use the plugin's own layout (rooms in the sidebar, a bottom navigation on phones), so /app and
// Pengelolaan's pages (/admin) read as one app. The nav entries feed the command palette (the layout places its
// sidebar itself); `commands` open the layout's create dialogs, `search` finds work through /api/ruangtim/search.
// The hooks make the app installable and readable offline (app/offline.ts, public/sw.js).

/** Leaders see Laporan and Aktivitas (the role comes from `primeMe`, run by the `session` hook). */
const leader = () => { const me = cachedMe(); return !!me && can(me.role, 'report.others') }

/** Asks the layout to open a create dialog (Layout.tsx listens). */
const create = (what: string) => () => window.dispatchEvent(new CustomEvent('ruangtim:create', { detail: what }))

async function search(query: string): Promise<SearchResult[]> {
  const words = query.trim().toLowerCase()
  const rooms: SearchResult[] = (cachedMe()?.rooms ?? []).filter(room => !room.archived && room.name.toLowerCase().includes(words)).slice(0, 5)
    .map(room => ({ id: `room:${room.id}`, label: room.name, group: 'Ruang', href: `/app/ruang/${room.id}`, icon: LayoutGrid }))
  const response = await fetch(`/api/ruangtim/search?${new URLSearchParams({ q: query.trim(), limit: '8' })}`)
  if (!response.ok) return rooms
  const page = await response.json() as SearchPage
  const all: SearchResult = { id: 'search:all', label: `Semua hasil untuk “${query.trim()}”`, group: 'Cari', href: `/app/cari?q=${encodeURIComponent(query.trim())}`, icon: Search }
  return [...rooms, ...page.hits.map(hit => ({
    id: `${hit.kind}:${hit.id}:${hit.link}`, label: hit.title, description: [hit.where, hit.roomName].filter(Boolean).join(' · ') || undefined,
    group: SEARCH_KIND_LABELS[hit.kind], href: hit.link,
  })), all]
}

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/tugas-saya', label: 'Tugas Saya', icon: CircleCheckBig, order: 1 },
    { area: 'app', path: '/app/pesan', label: 'Pesan', icon: Mail, order: 2 },
    { area: 'app', path: '/app/jadwal', label: 'Jadwal Saya', icon: Calendar, order: 3 },
    { area: 'app', path: '/app/ruang', label: 'Semua ruang', icon: LayoutGrid, order: 10 },
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: BarChart3, order: 20, visible: leader },
    { area: 'app', path: '/app/aktivitas', label: 'Aktivitas', icon: Activity, order: 21, visible: leader },
    { area: 'admin', path: '/admin/anggota', label: 'Anggota', icon: Users, order: 10 },
    { area: 'admin', path: '/admin/aplikasi', label: 'Logo & aplikasi', icon: ImageUp, order: 15 },
  ],
  layout: { app: Layout, admin: Layout },
  commands: [
    { area: 'app', id: 'ruangtim:undo', label: 'Urungkan', keywords: ['undo', 'batalkan'], icon: Undo2, shortcut: 'mod+z', run: undoLast },
    { area: 'app', id: 'ruangtim:task', label: 'Buat tugas', keywords: ['tugas', 'kartu'], icon: SquarePlus, run: create('task') },
    { area: 'app', id: 'ruangtim:post', label: 'Buat pengumuman', icon: Megaphone, run: create('post') },
    { area: 'app', id: 'ruangtim:event', label: 'Buat jadwal', keywords: ['acara', 'rapat'], icon: CalendarPlus, run: create('event') },
    { area: 'app', id: 'ruangtim:doc', label: 'Buat dokumen', icon: FilePlus, run: create('doc') },
    { area: 'app', id: 'ruangtim:room', label: 'Buat ruang', icon: LayoutGrid, run: create('room'), role: 'admin' },
    { area: 'app', id: 'ruangtim:invite', label: 'Undang orang', icon: UserPlus, run: create('invite'), role: 'admin' },
  ],
  search,
  start: (area) => {
    translateNetworkErrors()
    keepDataWhenOffline()
    if (area === 'app') void startOffline().catch((error: unknown) => console.warn('Mode offline belum siap.', error))
  },
  session: async (user) => {
    await rememberSession(user)
    if (user && !user.must_change_password) await primeMe()
  },
  offlineUser: async (area) => area === 'app' ? await offlineSession().catch(() => null) : null,
  logout: async (_user, next) => {
    const out = await next()
    if (out) await endSession()
    return out
  },
})

import { Bell, LayoutDashboard, PenLine, ShieldCheck, Tag, UserPen, UserRoundCheck } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'
import { isModerator, loadSession } from './app/session'
import { TopBar } from './app/TopBar'

const moderates = (user: AuthUser) => user.role === 'admin' || isModerator()

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Notifikasi', icon: Bell, order: 0 },
    { area: 'app', path: '/app/tulisan', label: 'Tulisan saya', icon: PenLine, order: 1 },
    { area: 'app', path: '/app/profil', label: 'Profil publik', icon: UserPen, order: 2 },
    { area: 'app', path: '/app/moderasi', label: 'Antrean & laporan', icon: ShieldCheck, order: 3, group: 'Moderasi', visible: moderates },
    { area: 'app', path: '/app/moderasi/tag', label: 'Tag', icon: Tag, order: 4, group: 'Moderasi', visible: moderates },
    { area: 'admin', path: '/admin', label: 'Ringkasan', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/moderator', label: 'Moderator', icon: UserRoundCheck, order: 5 },
  ],
  session: loadSession,
  header: { app: TopBar, admin: TopBar },
})

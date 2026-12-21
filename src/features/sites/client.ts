import { CalendarClock, CircleArrowUp, Contact, Globe, ScrollText } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

// Sidebar groups: Situs & klien (sites, clients), Perawatan (updates, vulnerabilities, schedules, site backups), Pantauan (reports, activity, alerts); the other plugins' entries take their orders from here.
// Only an admin sees sites (SPEC section 2); Situs stays visible as the home page, where a member reads why it is empty.
const admin = (user: AuthUser) => user.role === 'admin'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/sites', label: 'Situs', icon: Globe, group: 'Situs & klien', order: 0 },
    { area: 'app', path: '/app/clients', label: 'Klien', icon: Contact, group: 'Situs & klien', order: 1, visible: admin },
    { area: 'app', path: '/app/updates', label: 'Pembaruan', icon: CircleArrowUp, group: 'Perawatan', order: 2, visible: admin },
    { area: 'app', path: '/app/schedules', label: 'Jadwal', icon: CalendarClock, group: 'Perawatan', order: 4, visible: admin },
    { area: 'app', path: '/app/activity', label: 'Aktivitas', icon: ScrollText, group: 'Pantauan', order: 7, visible: admin },
  ],
})

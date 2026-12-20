import { CalendarClock, CircleArrowUp, Contact, Globe, ScrollText } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

// Only an admin sees sites (SPEC section 2); Situs stays visible as the home page, where a member reads why it is empty.
const admin = (user: AuthUser) => user.role === 'admin'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/situs', label: 'Situs', icon: Globe, order: 0 },
    { area: 'app', path: '/app/pembaruan', label: 'Pembaruan', icon: CircleArrowUp, order: 1, visible: admin },
    { area: 'app', path: '/app/jadwal', label: 'Jadwal', icon: CalendarClock, order: 2, visible: admin },
    { area: 'app', path: '/app/klien', label: 'Klien', icon: Contact, order: 2.2, visible: admin },
    { area: 'app', path: '/app/aktivitas', label: 'Aktivitas', icon: ScrollText, order: 2.5, visible: admin },
  ],
})

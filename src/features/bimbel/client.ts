import { Building2, Home, ScrollText } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { BranchPicker } from './app/branch'
import { loadMe, roleNow } from './app/me'

const pusat = () => roleNow() === 'pusat'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/cabang', label: 'Cabang', icon: Building2, order: 60, group: 'Pengelolaan', visible: pusat },
    { area: 'app', path: '/app/audit', label: 'Log audit', icon: ScrollText, order: 70, group: 'Pengelolaan', visible: pusat },
  ],
  header: { app: BranchPicker },
  session: (user) => loadMe(user !== null),
})

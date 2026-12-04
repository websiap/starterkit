import { Database, Home, Receipt, ScrollText, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { loadMe, roleNow } from './app/me'

const bendahara = () => roleNow() === 'bendahara'
const staff = () => roleNow() !== null

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/siswa', label: 'Siswa & tagihan', icon: Users, order: 20, visible: staff },
    { area: 'app', path: '/app/jenis-pembayaran', label: 'Jenis pembayaran', icon: Receipt, order: 30, visible: bendahara },
    { area: 'app', path: '/app/data-sekolah', label: 'Data sekolah', icon: Database, order: 60, group: 'Pengelolaan', visible: bendahara },
    { area: 'app', path: '/app/audit', label: 'Log audit', icon: ScrollText, order: 70, group: 'Pengelolaan', visible: bendahara },
  ],
  session: (user) => loadMe(user !== null),
})

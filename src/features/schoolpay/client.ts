import { BarChart3, Database, GraduationCap, History, Home, PiggyBank, Receipt, ScrollText, Users, Wallet } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { loadMe, roleNow } from './app/me'

const bendahara = () => roleNow() === 'bendahara'
const staff = () => roleNow() !== null

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/kasir', label: 'Kasir', icon: Wallet, order: 10, visible: staff },
    { area: 'app', path: '/app/transaksi', label: 'Transaksi', icon: History, order: 12, visible: staff },
    { area: 'app', path: '/app/tabungan', label: 'Tabungan', icon: PiggyBank, order: 25, visible: staff },
    { area: 'app', path: '/app/siswa', label: 'Siswa & tagihan', icon: Users, order: 20, visible: staff },
    { area: 'app', path: '/app/jenis-pembayaran', label: 'Jenis pembayaran', icon: Receipt, order: 30, visible: bendahara },
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: BarChart3, order: 40, visible: staff },
    { area: 'app', path: '/app/beasiswa', label: 'Beasiswa', icon: GraduationCap, order: 35, visible: bendahara },
    { area: 'app', path: '/app/data-sekolah', label: 'Data sekolah', icon: Database, order: 60, group: 'Pengelolaan', visible: bendahara },
    { area: 'app', path: '/app/audit', label: 'Log audit', icon: ScrollText, order: 70, group: 'Pengelolaan', visible: bendahara },
  ],
  session: (user) => loadMe(user !== null),
})

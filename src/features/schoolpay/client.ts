import { BarChart3, BadgeCheck, CalendarRange, Database, FileText, GraduationCap, History, Home, PiggyBank, Receipt, ScrollText, Users, Wallet } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { isStaff, type Role } from './contract'
import { DemoBadge } from './app/DemoMark'
import { loadMe, roleNow } from './app/me'

const bendahara = () => roleNow() === 'bendahara'
const staff = () => isStaff(roleNow())
const wali = () => roleNow() === 'wali'
const ROLE_LABELS: Record<Role, string> = { bendahara: 'Bendahara', kasir: 'Kasir', wali: 'Wali' }

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/kasir', label: 'Kasir', icon: Wallet, order: 10, visible: staff },
    { area: 'app', path: '/app/verifikasi', label: 'Verifikasi transfer', shortLabel: 'Verifikasi', icon: BadgeCheck, order: 11, visible: staff },
    { area: 'app', path: '/app/transfer', label: 'Transfer saya', shortLabel: 'Transfer', icon: FileText, order: 10, visible: wali },
    { area: 'app', path: '/app/transaksi', label: 'Transaksi', icon: History, order: 12, visible: staff },
    { area: 'app', path: '/app/tabungan', label: 'Tabungan', icon: PiggyBank, order: 25, visible: staff },
    { area: 'app', path: '/app/siswa', label: 'Siswa & tagihan', shortLabel: 'Siswa', icon: Users, order: 20, visible: staff },
    { area: 'app', path: '/app/persiapan', label: 'Persiapan tahun ajaran', icon: CalendarRange, order: 29, visible: bendahara },
    { area: 'app', path: '/app/jenis-pembayaran', label: 'Jenis pembayaran', icon: Receipt, order: 30, visible: bendahara },
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: BarChart3, order: 40, visible: staff },
    { area: 'app', path: '/app/beasiswa', label: 'Beasiswa', icon: GraduationCap, order: 35, visible: bendahara },
    { area: 'app', path: '/app/data-sekolah', label: 'Data sekolah', icon: Database, order: 60, group: 'Pengelolaan', visible: bendahara },
    { area: 'app', path: '/app/audit', label: 'Log audit', icon: ScrollText, order: 70, group: 'Pengelolaan', visible: bendahara },
  ],
  // Sample data (SPEC 13.2): a badge in the top bar of every page.
  header: { app: DemoBadge },
  session: (user) => loadMe(user !== null),
  // Sidebar, header and profile name the school role rather than the account's admin/member.
  roleLabel: () => { const role = roleNow(); return role ? ROLE_LABELS[role] : null },
})

import { ArrowLeftRight, Banknote, BookOpen, Building2, CalendarDays, ClipboardCheck, QrCode, UserCheck, Wallet, GraduationCap, Home, ScrollText, UserRound, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { BranchPicker } from './app/branch'
import { installDialogBack } from './app/dialog-back'
import { loadMe, roleNow, transfersNow } from './app/me'

const pusat = () => roleNow() === 'pusat'
const teacher = () => roleNow() === 'guru'
const manager = () => roleNow() === 'pusat' || roleNow() === 'cabang'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/siswa', label: 'Siswa', icon: Users, order: 10, visible: manager },
    { area: 'app', path: '/app/guru', label: 'Guru', icon: GraduationCap, order: 20, visible: manager },
    { area: 'app', path: '/app/siswa-saya', label: 'Siswa saya', icon: UserRound, order: 10, visible: teacher },
    { area: 'app', path: '/app/jadwal', label: 'Jadwal', icon: CalendarDays, order: 30, visible: manager },
    { area: 'app', path: '/app/jadwal-saya', label: 'Jadwal saya', icon: CalendarDays, order: 5, visible: teacher },
    { area: 'app', path: '/app/spp', label: 'Tagihan', icon: Banknote, order: 40, visible: manager },
    { area: 'app', path: '/app/transfer', label: 'Transfer', icon: ArrowLeftRight, order: 45, visible: () => manager() && transfersNow() },
    { area: 'app', path: '/app/kas', label: 'Kas', icon: Wallet, order: 50, visible: manager },
    { area: 'app', path: '/app/kehadiran', label: 'Kehadiran siswa', icon: ClipboardCheck, order: 32, visible: () => manager() || teacher() },
    { area: 'app', path: '/app/presensi', label: 'Presensi guru', icon: UserCheck, order: 35, visible: manager },
    { area: 'app', path: '/app/presensi/scan', label: 'Absen', icon: QrCode, order: 3, visible: teacher },
    { area: 'app', path: '/app/presensi/riwayat', label: 'Kehadiran saya', icon: UserCheck, order: 4, visible: teacher },
    { area: 'app', path: '/app/program', label: 'Program', icon: BookOpen, order: 55, group: 'Pengelolaan', visible: pusat },
    { area: 'app', path: '/app/cabang', label: 'Cabang', icon: Building2, order: 60, group: 'Pengelolaan', visible: pusat },
    { area: 'app', path: '/app/audit', label: 'Log audit', icon: ScrollText, order: 70, group: 'Pengelolaan', visible: pusat },
  ],
  header: { app: BranchPicker },
  start: () => installDialogBack(),
  session: (user) => loadMe(user !== null),
})

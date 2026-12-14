import { CalendarClock, DoorOpen, FileText, History, LayoutDashboard, ShieldCheck, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { defineClient } from '@/ui/pages'
import { queryClient } from '@/ui/shared'
import { currentAccount, forgetCurrent, rememberAccount, unsent } from './app/store'
import { keepShell } from './app/worker'
import { BackupNote } from './admin/BackupNote'

// `home` is disabled in this project: this plugin serves /app and /admin, so it lists them too. The hooks keep /app
// usable without a connection (docs/posjaga/SPEC.md).
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Shift', icon: ShieldCheck, order: 0 },
    { area: 'app', path: '/app/guests', label: 'Tamu', icon: DoorOpen, order: 1 },
    { area: 'app', path: '/app/history', label: 'Riwayat', icon: History, order: 2 },
    { area: 'admin', path: '/admin', label: 'Beranda', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/reports', label: 'Laporan', icon: FileText, order: 1 },
    { area: 'admin', path: '/admin/guests', label: 'Tamu', icon: DoorOpen, order: 2 },
    { area: 'admin', path: '/admin/incidents', label: 'Kejadian', icon: TriangleAlert, order: 3 },
    { area: 'admin', path: '/admin/schedule', label: 'Jadwal shift', shortLabel: 'Jadwal', icon: CalendarClock, order: 4 },
  ],
  backupNote: BackupNote,
  start: (area) => { if (area === 'app') void keepShell().catch(() => toast.error('Aplikasi belum bisa dibuka tanpa koneksi. Muat ulang halaman saat ada sinyal.')) },
  session: async (user) => {
    try { await (user && !user.must_change_password ? rememberAccount(user) : forgetCurrent()) }
    catch { toast.error('Penyimpanan HP tidak bisa dipakai. Catatan tidak bisa disimpan tanpa koneksi.') }
  },
  offlineUser: async (area) => (area === 'app' ? (await currentAccount())?.user ?? null : null),
  logout: async (user, next) => {
    const { mine } = await unsent(user.id).catch(() => ({ mine: 0 }))
    if (mine && !window.confirm(`${mine} catatan Anda belum terkirim. Kalau keluar sekarang, catatan tetap tersimpan di HP ini dan baru terkirim setelah Anda masuk lagi. Tetap keluar?`)) return false
    if (!await next()) return false
    await forgetCurrent().catch(() => {})
    queryClient.clear()
    return true
  },
})

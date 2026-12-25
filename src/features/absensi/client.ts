import { CalendarDays, CalendarOff, ClipboardCheck, ClipboardList, Clock, FileText, History, IdCard, LayoutDashboard, MapPin, MapPinCheck, Sheet, Timer } from 'lucide-react'
import ReviewLink from '@/features/review/admin/ReviewLink'
import { defineClient } from '@/ui/pages'
import BackupNote from './admin/BackupNote'
import BottomNavLayout from './app/BottomNavLayout'

// /app is the employees' phone app: tabs at the bottom (BottomNavLayout) instead of the sidebar. /admin keeps the sidebar.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Absen', icon: MapPinCheck, order: 0 },
    { area: 'app', path: '/app/attendance', label: 'Riwayat', icon: History, order: 1 },
    { area: 'app', path: '/app/overtime', label: 'Lembur', icon: Timer, order: 2 },
    { area: 'app', path: '/app/leave', label: 'Izin', icon: FileText, order: 3 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/review', label: 'Perlu dicek', icon: ClipboardCheck, order: 1, group: 'Kehadiran' },
    { area: 'admin', path: '/admin/reports', label: 'Laporan', icon: ClipboardList, order: 2, group: 'Kehadiran' },
    { area: 'admin', path: '/admin/recap', label: 'Rekap bulanan', icon: Sheet, order: 3, group: 'Kehadiran' },
    { area: 'admin', path: '/admin/leave', label: 'Izin', icon: CalendarOff, order: 4, group: 'Kehadiran' },
    { area: 'admin', path: '/admin/overtime', label: 'Lembur', icon: Timer, order: 5, group: 'Kehadiran' },
    { area: 'admin', path: '/admin/employees', label: 'Karyawan', icon: IdCard, order: 6, group: 'Data master' },
    { area: 'admin', path: '/admin/shifts', label: 'Shift', icon: Clock, order: 7, group: 'Data master' },
    { area: 'admin', path: '/admin/locations', label: 'Lokasi', icon: MapPin, order: 8, group: 'Data master' },
    { area: 'admin', path: '/admin/holidays', label: 'Hari libur', icon: CalendarDays, order: 9, group: 'Data master' },
  ],
  layout: { app: BottomNavLayout },
  header: { admin: ReviewLink },
  backupNote: BackupNote,
})

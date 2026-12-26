import { BarChart3, CalendarDays, CreditCard, LayoutDashboard, Mail, MapPin, Palette, Percent } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { BackupNote } from './admin/BackupNote'

export default defineClient({
  backupNote: BackupNote,
  nav: [
    { area: 'app', path: '/app', label: 'Dasbor', icon: LayoutDashboard, order: 0 },
    { area: 'app', path: '/app/acara', label: 'Acara', icon: CalendarDays, order: 10 },
    { area: 'app', path: '/app/lokasi', label: 'Lokasi', icon: MapPin, order: 20 },
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: BarChart3, order: 30 },
    { area: 'admin', path: '/admin/pembayaran', label: 'Pembayaran', icon: CreditCard, order: 70 },
    { area: 'admin', path: '/admin/pajak', label: 'Pajak & biaya', icon: Percent, order: 72 },
    { area: 'admin', path: '/admin/penyelenggara', label: 'Halaman depan', icon: Palette, order: 74 },
    { area: 'admin', path: '/admin/email', label: 'Template email', icon: Mail, order: 76 },
  ],
})

/** @jsxImportSource react */
import { BookOpen, ChartColumn, DatabaseBackup, History, LayoutDashboard, Receipt, Settings, SlidersHorizontal, Ticket, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/transaksi', label: 'Transaksi', icon: Receipt },
    { path: '/admin/laporan', label: 'Laporan', icon: ChartColumn },
    { path: '/admin/materi', label: 'Materi & link', icon: BookOpen },
    { path: '/admin/voucher', label: 'Voucher', icon: Ticket },
    { path: '/admin/audit', label: 'Audit log', icon: History },
    { path: '/admin/pengaturan', label: 'Pengaturan Infaq', icon: SlidersHorizontal },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/settings', label: 'Pengaturan sistem', icon: Settings },
    { path: '/admin/backup', label: 'Backup', icon: DatabaseBackup },
  ],
  crossLink: () => ({ href: '/', label: 'Buka situs' }),
  routes,
})

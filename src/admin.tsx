/** @jsxImportSource react */
import { DatabaseBackup, FileText, Files, LayoutDashboard, Settings, Tags, Users } from 'lucide-react'
import routes from '~admin-pages'
import { mountArea } from '@/ui/Shell'
import { withCmsData } from '@/admin/cms'

mountArea({
  base: '/admin',
  label: 'Admin',
  adminOnly: true,
  nav: [
    { path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/posts', label: 'Artikel', icon: FileText },
    { path: '/admin/pages', label: 'Page', icon: Files },
    { path: '/admin/categories', label: 'Kategori', icon: Tags },
    { path: '/admin/users', label: 'Pengguna', icon: Users },
    { path: '/admin/settings', label: 'Pengaturan', icon: Settings },
    { path: '/admin/backup', label: 'Backup', icon: DatabaseBackup },
  ],
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes: withCmsData(routes),
})

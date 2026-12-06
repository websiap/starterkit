import { FileText, Files, FolderTree, Images, LayoutDashboard, Plus, Tags } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { ViewSite } from './app/ViewSite'

// `home` is disabled: this plugin serves /app and /admin. The dashboard is /admin; admins who open /app (the starter's
// home in combined areas: the logo, the first admin's setup) are sent on to it. Its entry sits in the `app` list so the
// "Konten" heading comes before "Situs" (the starter's entries, regrouped in src/project/config.ts); the sidebar links
// it as another bundle's page.
export default defineClient({
  nav: [
    { area: 'app', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0, group: 'Konten', visible: (user) => user.role === 'admin' },
    { area: 'admin', path: '/admin/posts', label: 'Artikel', icon: FileText, order: 1, group: 'Konten' },
    { area: 'admin', path: '/admin/pages', label: 'Halaman', icon: Files, order: 2, group: 'Konten' },
    { area: 'admin', path: '/admin/categories', label: 'Kategori', icon: FolderTree, order: 3, group: 'Konten' },
    { area: 'admin', path: '/admin/tags', label: 'Tag', icon: Tags, order: 4, group: 'Konten' },
    { area: 'admin', path: '/admin/media', label: 'Media', icon: Images, order: 5, group: 'Konten' },
  ],
  // Combined areas show the `app` components on every page, the admin pages included.
  header: { app: ViewSite },
  session: (user, area) => {
    if (user?.role === 'admin' && area === 'app' && window.location.pathname === '/app') window.location.replace('/admin')
  },
  commands: [
    { id: 'blog.new', area: 'admin', label: 'Tulis artikel', keywords: ['baru', 'post'], icon: Plus, href: '/admin/posts/new' },
  ],
})

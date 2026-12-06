import { FileText, Files, FolderTree, Image, LayoutDashboard, Plus, Tags } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// `home` is disabled: this plugin serves /app and /admin, so it lists them too. Areas are combined, so the one
// dashboard sits at /app and the blog's pages under "Pengelolaan".
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/posts', label: 'Artikel', icon: FileText, order: 1 },
    { area: 'admin', path: '/admin/pages', label: 'Halaman', icon: Files, order: 2 },
    { area: 'admin', path: '/admin/categories', label: 'Kategori', icon: FolderTree, order: 3 },
    { area: 'admin', path: '/admin/tags', label: 'Tag', icon: Tags, order: 4 },
    { area: 'admin', path: '/admin/media', label: 'Media', icon: Image, order: 5 },
  ],
  commands: [
    { id: 'blog.new', area: 'admin', label: 'Tulis artikel', keywords: ['baru', 'post'], icon: Plus, href: '/admin/posts/new' },
  ],
})

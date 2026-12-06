import { FileText, Files, FolderTree, Images, LayoutDashboard, Plus, Tags } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// `home` is disabled: this plugin serves /app and /admin, so it lists them too. Areas are combined, so the one
// dashboard sits at /app; it and the blog's pages share the "Konten" heading (the starter's entries go under "Situs",
// in src/project/config.ts).
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Dashboard', icon: LayoutDashboard, order: 0, group: 'Konten' },
    { area: 'admin', path: '/admin/posts', label: 'Artikel', icon: FileText, order: 1, group: 'Konten' },
    { area: 'admin', path: '/admin/pages', label: 'Halaman', icon: Files, order: 2, group: 'Konten' },
    { area: 'admin', path: '/admin/categories', label: 'Kategori', icon: FolderTree, order: 3, group: 'Konten' },
    { area: 'admin', path: '/admin/tags', label: 'Tag', icon: Tags, order: 4, group: 'Konten' },
    { area: 'admin', path: '/admin/media', label: 'Media', icon: Images, order: 5, group: 'Konten' },
  ],
  commands: [
    { id: 'blog.new', area: 'admin', label: 'Tulis artikel', keywords: ['baru', 'post'], icon: Plus, href: '/admin/posts/new' },
  ],
})

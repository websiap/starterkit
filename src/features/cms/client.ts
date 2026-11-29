import { Boxes, FileText, Files, Home, Image, LayoutDashboard, LayoutTemplate, Tags } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// `home` is disabled in this project: this plugin serves /app and /admin, so it lists them too.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/posts', label: 'Artikel', icon: FileText, order: 1 },
    { area: 'admin', path: '/admin/pages', label: 'Page', icon: Files, order: 2 },
    { area: 'admin', path: '/admin/categories', label: 'Kategori', icon: Tags, order: 3 },
    { area: 'admin', path: '/admin/types', label: 'Tipe konten', icon: Boxes, order: 4 },
    { area: 'admin', path: '/admin/media', label: 'Media', icon: Image, order: 5 },
    { area: 'admin', path: '/admin/templates', label: 'Template', icon: LayoutTemplate, order: 6 },
  ],
})

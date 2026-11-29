import { Boxes, FileText, Files, Home, Image, LayoutDashboard, LayoutTemplate, Tags, Workflow } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// `home` is disabled in this project: this plugin serves /app and /admin, so it lists them too. The admin entries sit
// in two groups; the starter's users, settings, and backup stay in the default "Menu" group below them.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0, group: 'Konten' },
    // The built-in types (builtin.ts); other types are reached through Tipe konten.
    { area: 'admin', path: '/admin/types/artikel', label: 'Artikel', icon: FileText, order: 1, group: 'Konten' },
    { area: 'admin', path: '/admin/types/halaman', label: 'Halaman', icon: Files, order: 2, group: 'Konten' },
    { area: 'admin', path: '/admin/types/kategori', label: 'Kategori', icon: Tags, order: 3, group: 'Konten' },
    { area: 'admin', path: '/admin/media', label: 'Media', icon: Image, order: 4, group: 'Konten' },
    { area: 'admin', path: '/admin/types', label: 'Tipe konten', icon: Boxes, order: 5, group: 'Struktur situs' },
    { area: 'admin', path: '/admin/templates', label: 'Template', icon: LayoutTemplate, order: 6, group: 'Struktur situs' },
    { area: 'admin', path: '/admin/migrations', label: 'Migrasi skema', icon: Workflow, order: 7, group: 'Struktur situs' },
  ],
})

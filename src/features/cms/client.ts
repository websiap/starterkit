import { Boxes, FileText, Files, Home, House, Image, LayoutDashboard, LayoutTemplate, Menu, Palette, Shapes, Tags, Workflow } from 'lucide-react'
import NavSync from '@/features/cms/admin/NavSync'
import { sidebar } from '@/features/cms/admin/sidebar'
import { defineClient, type NavEntry } from '@/ui/pages'

const ICONS: Record<string, NavEntry['icon']> = { artikel: FileText, halaman: Files, kategori: Tags }
/** Shown in "Mode lanjutan" only. Hidden, not forbidden: their APIs answer every admin. */
const ADVANCED: NavEntry[] = [
  { area: 'admin', path: '/admin/types', label: 'Tipe konten', icon: Boxes, order: 5, group: 'Mode lanjutan' },
  { area: 'admin', path: '/admin/templates', label: 'Template', icon: LayoutTemplate, order: 6, group: 'Mode lanjutan' },
  { area: 'admin', path: '/admin/migrations', label: 'Migrasi skema', icon: Workflow, order: 7, group: 'Mode lanjutan' },
]

// `home` is disabled in this project: this plugin serves /app and /admin, so it lists them too. The starter's users,
// settings, and backup stay in the default "Menu" group below the content.
export default defineClient({
  // Read on every render: the content types come from the database (admin/sidebar.ts).
  get nav(): NavEntry[] {
    const types = sidebar.types.map(({ id, label }): NavEntry => ({
      area: 'admin', path: `/admin/types/${id}`, label, icon: ICONS[id] ?? Shapes, order: id in ICONS ? Object.keys(ICONS).indexOf(id) + 1 : 3.5, group: 'Konten',
    }))
    return [
      { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
      { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0, group: 'Konten' },
      ...types,
      { area: 'admin', path: '/admin/media', label: 'Media', icon: Image, order: 4, group: 'Konten' },
      { area: 'admin', path: '/admin/menus', label: 'Menu', icon: Menu, order: 4.1, group: 'Tampilan situs' },
      { area: 'admin', path: '/admin/home-page', label: 'Beranda', icon: House, order: 4.2, group: 'Tampilan situs' },
      { area: 'admin', path: '/admin/appearance', label: 'Tampilan', icon: Palette, order: 4.3, group: 'Tampilan situs' },
      ...ADVANCED,
    ]
  },
  navVisible: (_user, path) => sidebar.advanced || !ADVANCED.some(entry => entry.path === path),
  header: { admin: NavSync },
})

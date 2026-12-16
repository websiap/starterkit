import { Home, LayoutList } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// The sidebar follows the reference product's menu order (SPEC decision 8). Entries join as their pages are built.
export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/halaman', label: 'Halaman Saya', icon: LayoutList, order: 1 },
  ],
})

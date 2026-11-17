import { Home, PackagePlus } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 }],
  links: [{ area: 'app', href: '/', label: 'Halaman installer', icon: PackagePlus }],
})

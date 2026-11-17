import { AppWindow, Home, PackagePlus } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Aplikasi saya', icon: AppWindow, order: 0 },
    { area: 'app', path: '/app/pasang', label: 'Pasang aplikasi', icon: PackagePlus, order: 10 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: Home, order: 0 },
  ],
})

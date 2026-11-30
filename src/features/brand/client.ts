import { Image } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/brand', label: 'Logo & aplikasi', icon: Image, order: 85 },
  ],
})

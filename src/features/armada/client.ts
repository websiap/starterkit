import { Car, Home } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'admin', path: '/admin/mobil', label: 'Mobil', icon: Car, order: 5 },
  ],
})

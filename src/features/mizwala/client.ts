import { Clock, Tv } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/mizwala/waktu', label: 'Waktu sholat', icon: Clock, order: 20 },
    { area: 'admin', path: '/admin/mizwala/layar', label: 'Layar', icon: Tv, order: 21 }],
})

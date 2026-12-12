import { Clock } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/mizwala/waktu', label: 'Waktu sholat', icon: Clock, order: 20 }],
})

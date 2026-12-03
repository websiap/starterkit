import { BellRing } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/alerts', label: 'Peringatan', icon: BellRing, order: 60 }],
})

import { Boxes } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/inventory', label: 'Persediaan', icon: Boxes, order: 88.6 },
  ],
})

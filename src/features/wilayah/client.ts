import { Database } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin', label: 'Data wilayah', icon: Database, order: 0 },
  ],
})

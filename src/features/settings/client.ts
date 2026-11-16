import { Settings } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/settings', label: 'Pengaturan', icon: Settings, order: 80 },
  ],
})

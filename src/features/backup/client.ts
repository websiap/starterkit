import { DatabaseBackup } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/backup', label: 'Backup', icon: DatabaseBackup, order: 90 },
  ],
})

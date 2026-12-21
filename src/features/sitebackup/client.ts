import { HardDriveUpload } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/site-backups', label: 'Backup situs', icon: HardDriveUpload, group: 'Perawatan', order: 5, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

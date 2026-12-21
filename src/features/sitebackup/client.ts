import { HardDriveUpload } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/backup', label: 'Backup situs', icon: HardDriveUpload, order: 2.4, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

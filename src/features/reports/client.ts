import { FileText } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/reports', label: 'Laporan', icon: FileText, group: 'Pantauan', order: 6, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

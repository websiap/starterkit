import { FileText } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: FileText, order: 2.3, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

import { PenLine } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/articles', label: 'Tulisan', icon: PenLine, group: 'Situs & klien', order: 1.5, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

import { Bell } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/alerts', label: 'Peringatan', icon: Bell, group: 'Pantauan', order: 8, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

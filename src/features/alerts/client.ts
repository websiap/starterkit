import { Bell } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/peringatan', label: 'Peringatan', icon: Bell, order: 3, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

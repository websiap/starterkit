import { ShieldAlert } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/vulnerabilities', label: 'Kerentanan', icon: ShieldAlert, group: 'Perawatan', order: 3, visible: (user: AuthUser) => user.role === 'admin' },
  ],
})

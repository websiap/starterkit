import { Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/users', label: 'Pengguna', icon: Users, order: 10 },
  ],
})

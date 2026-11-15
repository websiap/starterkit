import { Users } from 'lucide-react'
import type { NavEntry } from '@/ui/pages'

export default [
  { area: 'admin', path: '/admin/users', label: 'Pengguna', icon: Users, order: 10 },
] satisfies NavEntry[]

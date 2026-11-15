import { Settings } from 'lucide-react'
import type { NavEntry } from '@/ui/pages'

export default [
  { area: 'admin', path: '/admin/settings', label: 'Pengaturan', icon: Settings, order: 80 },
] satisfies NavEntry[]

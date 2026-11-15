import { DatabaseBackup } from 'lucide-react'
import type { NavEntry } from '@/ui/pages'

export default [
  { area: 'admin', path: '/admin/backup', label: 'Backup', icon: DatabaseBackup, order: 90 },
] satisfies NavEntry[]

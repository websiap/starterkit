import { FileText } from 'lucide-react'
import type { NavEntry } from '@/ui/pages'

export default [
  { area: 'app', path: '/app/notes', label: 'Catatan', icon: FileText, order: 20 },
] satisfies NavEntry[]

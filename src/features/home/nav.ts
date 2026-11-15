import { Home, LayoutDashboard } from 'lucide-react'
import type { NavEntry } from '@/ui/pages'

export default [
  { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
  { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
] satisfies NavEntry[]

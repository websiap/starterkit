import { Home, LayoutDashboard } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { t } from '@/locale'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: t('Beranda'), icon: Home, order: 0 },
    { area: 'admin', path: '/admin', label: t('Dashboard'), icon: LayoutDashboard, order: 0 },
  ],
})

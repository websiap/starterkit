import { Scale, TrendingUp, Waves } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/reports/profit-loss', label: 'Laba rugi', icon: TrendingUp, order: 280, group: 'Laporan' },
    { area: 'app', path: '/app/reports/balance-sheet', label: 'Neraca', icon: Scale, order: 281, group: 'Laporan' },
    { area: 'app', path: '/app/reports/cash-flow', label: 'Arus kas', icon: Waves, order: 282, group: 'Laporan' },
  ],
})

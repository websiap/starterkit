import { Boxes, Percent, Scale, ShoppingBag, TrendingUp, Truck, Users, Waves } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/reports/profit-loss', label: 'Laba rugi', icon: TrendingUp, order: 280, group: 'Laporan' },
    { area: 'app', path: '/app/reports/balance-sheet', label: 'Neraca', icon: Scale, order: 281, group: 'Laporan' },
    { area: 'app', path: '/app/reports/cash-flow', label: 'Arus kas', icon: Waves, order: 282, group: 'Laporan' },
    { area: 'app', path: '/app/reports/sales-by-customer', label: 'Penjualan per pelanggan', icon: Users, order: 340, group: 'Laporan' },
    { area: 'app', path: '/app/reports/sales-by-item', label: 'Penjualan per barang', icon: Boxes, order: 341, group: 'Laporan' },
    { area: 'app', path: '/app/reports/purchases-by-vendor', label: 'Pembelian per pemasok', icon: Truck, order: 342, group: 'Laporan' },
    { area: 'app', path: '/app/reports/purchases-by-item', label: 'Pembelian per barang', icon: ShoppingBag, order: 343, group: 'Laporan' },
    { area: 'app', path: '/app/reports/tax-summary', label: 'Ringkasan pajak', icon: Percent, order: 344, group: 'Laporan' },
  ],
})

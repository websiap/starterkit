import { ShoppingCart } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/sales', label: 'Penjualan', icon: ShoppingCart, order: 88 },
  ],
})

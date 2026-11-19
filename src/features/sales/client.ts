import { FileText, ShoppingCart } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/invoices', label: 'Faktur', icon: FileText, order: 201, group: 'Penjualan' },
    { area: 'admin', path: '/admin/sales', label: 'Penjualan', icon: ShoppingCart, order: 88 },
  ],
})

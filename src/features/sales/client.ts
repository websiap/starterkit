import { FileText, Plus, ShoppingCart } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/invoices', label: 'Faktur', icon: FileText, order: 201, group: 'Penjualan' },
    { area: 'admin', path: '/admin/sales', label: 'Penjualan', icon: ShoppingCart, order: 88 },
  ],
  commands: [
    { id: 'sales.invoice.new', area: 'app', label: 'Faktur penjualan baru', group: 'Penjualan', keywords: ['faktur', 'invoice', 'tagihan', 'penjualan'], shortcut: 'shift+i', icon: Plus, href: '/app/invoices/new' },
  ],
})

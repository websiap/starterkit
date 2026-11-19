import { FilePlus2, Plus, ShoppingBag } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/bills', label: 'Tagihan', icon: FilePlus2, order: 211, group: 'Pembelian' },
    { area: 'admin', path: '/admin/purchases', label: 'Pembelian', icon: ShoppingBag, order: 88.5 },
  ],
  commands: [
    { id: 'purchases.bill.new', area: 'app', label: 'Tagihan pembelian baru', group: 'Pembelian', keywords: ['tagihan', 'bill', 'pembelian', 'pemasok', 'utang'], shortcut: 'shift+b', icon: Plus, href: '/app/bills/new' },
  ],
})

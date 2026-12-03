import { Boxes, Inbox } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { ProductSwitcher } from './app/ProductSwitcher'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Inbox', icon: Inbox, order: 0 },
    { area: 'admin', path: '/admin/feedback/produk', label: 'Produk', icon: Boxes, order: 10 },
  ],
  header: { app: ProductSwitcher, admin: ProductSwitcher },
})

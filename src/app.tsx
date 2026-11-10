/** @jsxImportSource react */
import { ChartNoAxesCombined, ReceiptText, Tags } from 'lucide-react'
import routes from '~app-pages'
import { mountArea } from '@/ui/Shell'

mountArea({
  base: '/app',
  label: 'Catat Bareng',
  nav: [
    { path: '/app', label: 'Pengeluaran', icon: ReceiptText },
    { path: '/app/summary', label: 'Ringkasan', icon: ChartNoAxesCombined },
    { path: '/app/categories', label: 'Kategori', icon: Tags },
  ],
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes,
})

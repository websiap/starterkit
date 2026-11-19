import { Plus, Truck, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { ContactHit } from './contract'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/customers', label: 'Pelanggan', icon: Users, order: 200, group: 'Penjualan' },
    { area: 'app', path: '/app/vendors', label: 'Pemasok', icon: Truck, order: 210, group: 'Pembelian' },
  ],
  commands: [
    { id: 'contacts.customer.new', area: 'app', label: 'Pelanggan baru', group: 'Penjualan', keywords: ['pelanggan', 'customer', 'kontak', 'klien'], shortcut: 'shift+c', icon: Plus, href: '/app/customers?new=1' },
    { id: 'contacts.vendor.new', area: 'app', label: 'Pemasok baru', group: 'Pembelian', keywords: ['pemasok', 'vendor', 'supplier', 'kontak'], shortcut: 'shift+v', icon: Plus, href: '/app/vendors?new=1' },
  ],
  // Customers and vendors by name, company, phone, or email.
  search: async (query) => {
    const { items } = await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q: query })}`)
    return items.map((hit) => ({ id: `contact:${hit.id}`, label: hit.label, description: hit.description, group: hit.kind === 'customer' ? 'Pelanggan' : 'Pemasok',
      href: `${hit.kind === 'customer' ? '/app/customers' : '/app/vendors'}?view=${hit.id}`, icon: hit.kind === 'customer' ? Users : Truck }))
  },
})

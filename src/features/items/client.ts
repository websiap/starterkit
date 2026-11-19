import { Package, Percent, Plus, Ruler, Tags } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { ItemHit } from './contract'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/items', label: 'Barang & jasa', icon: Package, order: 250, group: 'Barang' },
    { area: 'app', path: '/app/items/categories', label: 'Kategori', icon: Tags, order: 251, group: 'Barang' },
    { area: 'app', path: '/app/items/units', label: 'Satuan', icon: Ruler, order: 252, group: 'Barang' },
    { area: 'admin', path: '/admin/taxes', label: 'Pajak', icon: Percent, order: 86 },
  ],
  commands: [
    { id: 'items.item.new', area: 'app', label: 'Barang atau jasa baru', group: 'Barang', keywords: ['barang', 'jasa', 'produk', 'item', 'layanan'], shortcut: 'shift+t', icon: Plus, href: '/app/items?new=1' },
  ],
  // Items by name or code.
  search: async (query) => {
    const { items } = await request<{ items: ItemHit[] }>(`/api/items/search?${new URLSearchParams({ q: query })}`)
    return items.map((hit) => ({ id: `item:${hit.id}`, label: hit.label, description: hit.description, group: 'Barang & jasa', href: `/app/items?view=${hit.id}`, icon: Package }))
  },
})

import { Boxes, ClipboardList, History, PackageSearch, Plus, Warehouse } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { AdjustmentSummary } from './contract'
import { registerPeek } from '@/features/ledger/app/peek'

// Links to these records inside another drawer open them stacked on top (ledger/app/peek.tsx).
registerPeek('/app/stock-adjustments', () => import('./app/AdjustmentDrawer').then((module) => module.AdjustmentDrawer), '/api/inventory/adjustments')

export default defineClient({
  nav: [
    { area: 'app', path: '/app/stock-adjustments', label: 'Penyesuaian stok', icon: ClipboardList, order: 253, group: 'Barang' },
    { area: 'app', path: '/app/reports/stock-valuation', label: 'Valuasi persediaan', icon: Warehouse, order: 345, group: 'Laporan' },
    { area: 'app', path: '/app/reports/stock-summary', label: 'Ringkasan stok', icon: PackageSearch, order: 346, group: 'Laporan' },
    { area: 'app', path: '/app/reports/stock-movements', label: 'Mutasi barang', icon: History, order: 347, group: 'Laporan' },
    { area: 'admin', path: '/admin/inventory', label: 'Persediaan', icon: Boxes, order: 88.6 },
  ],
  commands: [
    { id: 'inventory.adjustment.new', area: 'app', label: 'Penyesuaian stok baru', group: 'Barang', keywords: ['penyesuaian', 'stok', 'opname', 'persediaan', 'rusak', 'hilang', 'adjustment'], icon: Plus, href: '/app/stock-adjustments/new' },
  ],
  // Adjustments by number, reason, or note.
  search: async (query) => {
    const { items } = await request<{ items: AdjustmentSummary[] }>(`/api/inventory/adjustments?${new URLSearchParams({ q: query, size: '8' })}`)
    return items.map((hit) => ({ id: `adjustment:${hit.id}`, label: hit.number, description: hit.reason || undefined, group: 'Penyesuaian stok', href: `/app/stock-adjustments?view=${hit.id}`, icon: ClipboardList }))
  },
})

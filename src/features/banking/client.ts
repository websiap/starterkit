import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, HandCoins, Landmark, List, PiggyBank, Wand2 } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { BankingHit } from './contract'
import { registerPeek } from '@/features/ledger/app/peek'

// Links to these records inside another drawer open them stacked on top (ledger/app/peek.tsx).
registerPeek('/app/banking/transactions', () => import('./app/TransactionDrawer').then((module) => module.TransactionDrawer), '/api/bank-transactions')

export default defineClient({
  nav: [
    { area: 'app', path: '/app/banking', label: 'Kas & Bank', icon: Landmark, order: 221, group: 'Kas & Bank' },
    { area: 'app', path: '/app/banking/transactions', label: 'Transaksi kas & bank', icon: List, order: 222, group: 'Kas & Bank' },
    { area: 'app', path: '/app/banking/rules', label: 'Aturan bank', icon: Wand2, order: 223, group: 'Kas & Bank' },
  ],
  commands: [
    { id: 'banking.owner_drawing.new', area: 'app', label: 'Prive', group: 'Kas & Bank', keywords: ['prive', 'ambil', 'pemilik', 'drawing'], icon: HandCoins, href: '/app/banking/transactions?new=owner_drawing' },
    { id: 'banking.owner_contribution.new', area: 'app', label: 'Setoran modal', group: 'Kas & Bank', keywords: ['modal', 'setor', 'pemilik', 'investasi'], icon: PiggyBank, href: '/app/banking/transactions?new=owner_contribution' },
    { id: 'banking.transfer.new', area: 'app', label: 'Transfer antar akun', group: 'Kas & Bank', keywords: ['transfer', 'pindah', 'kas', 'bank', 'setor tunai'], shortcut: 'shift+f', icon: ArrowLeftRight, href: '/app/banking/transactions?new=transfer' },
    { id: 'banking.money_out.new', area: 'app', label: 'Uang keluar', group: 'Kas & Bank', keywords: ['keluar', 'bayar', 'kas keluar', 'biaya'], shortcut: 'shift+k', icon: ArrowUpRight, href: '/app/banking/transactions?new=money_out' },
    { id: 'banking.money_in.new', area: 'app', label: 'Uang masuk', group: 'Kas & Bank', keywords: ['masuk', 'terima', 'kas masuk', 'bunga'], shortcut: 'shift+n', icon: ArrowDownLeft, href: '/app/banking/transactions?new=money_in' },
  ],
  // Cash and bank transactions by number, reference, memo, or contact.
  search: async (query) => {
    const { items } = await request<{ items: BankingHit[] }>(`/api/banking/search?${new URLSearchParams({ q: query })}`)
    return items.map((hit) => ({ id: `${hit.kind}:${hit.id}`, label: hit.label, description: hit.description, group: 'Transaksi kas & bank', href: `/app/banking/transactions?view=${hit.id}`, icon: List }))
  },
})

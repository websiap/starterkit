import { BookOpen, BookText, Hash, ImagePlus, Landmark, ListTree, Lock, Plus, Scale, ScrollText, Sigma } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { SearchHit } from './contract'
import { registerPeek } from './app/peek'

// Links to these records inside another drawer open them stacked on top (ledger/app/peek.tsx).
registerPeek('/app/journals', () => import('./app/JournalDrawer').then((module) => module.JournalDrawer), '/api/ledger/journals')

export default defineClient({
  nav: [
    { area: 'app', path: '/app/journals', label: 'Jurnal umum', icon: BookText, order: 100, group: 'Akuntansi' },
    { area: 'app', path: '/app/accounts', label: 'Daftar akun', icon: ListTree, order: 110, group: 'Akuntansi' },
    { area: 'app', path: '/app/reports/trial-balance', label: 'Neraca saldo', icon: Sigma, order: 300, group: 'Laporan' },
    { area: 'app', path: '/app/reports/general-ledger', label: 'Buku besar', icon: BookOpen, order: 310, group: 'Laporan' },
    { area: 'app', path: '/app/reports/journal', label: 'Jurnal', icon: ScrollText, order: 320, group: 'Laporan' },
    { area: 'admin', path: '/admin/books', label: 'Pembukuan', icon: Landmark, order: 84 },
    { area: 'admin', path: '/admin/lock-date', label: 'Tanggal kunci', icon: Lock, order: 85 },
    { area: 'admin', path: '/admin/logo', label: 'Logo usaha', icon: ImagePlus, order: 89 },
    { area: 'admin', path: '/admin/sequences', label: 'Penomoran', icon: Hash, order: 87 },
    { area: 'app', path: '/app/opening-balances', label: 'Saldo awal', icon: Scale, order: 120, group: 'Akuntansi' },
  ],
  commands: [
    { id: 'ledger.journal.new', area: 'app', label: 'Jurnal umum baru', group: 'Akuntansi', keywords: ['jurnal', 'penyesuaian', 'koreksi'], shortcut: 'shift+j', icon: Plus, href: '/app/journals/new' },
    { id: 'ledger.account.new', area: 'app', label: 'Akun baru', group: 'Akuntansi', keywords: ['akun', 'coa', 'perkiraan'], icon: Plus, href: '/app/accounts?new=1' },
  ],
  // Accounts by code or name, journals by number or reference.
  search: async (query) => {
    const { items } = await request<{ items: SearchHit[] }>(`/api/ledger/search?${new URLSearchParams({ q: query })}`)
    return items.map((hit) => hit.kind === 'account'
      ? { id: `account:${hit.id}`, label: hit.label, description: hit.description, group: 'Akun', href: `/app/accounts?view=${hit.id}`, icon: ListTree }
      : { id: `journal:${hit.id}`, label: hit.label, description: hit.description, group: 'Jurnal umum', href: `/app/journals?view=${hit.id}`, icon: BookText })
  },
})

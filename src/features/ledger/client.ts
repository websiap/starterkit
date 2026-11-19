import { BookOpen, BookText, ListTree, Lock, Plus, Scale, ScrollText, Sigma } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/journals', label: 'Jurnal umum', icon: BookText, order: 100, group: 'Akuntansi' },
    { area: 'app', path: '/app/accounts', label: 'Daftar akun', icon: ListTree, order: 110, group: 'Akuntansi' },
    { area: 'app', path: '/app/reports/trial-balance', label: 'Neraca saldo', icon: Sigma, order: 300, group: 'Laporan' },
    { area: 'app', path: '/app/reports/general-ledger', label: 'Buku besar', icon: BookOpen, order: 310, group: 'Laporan' },
    { area: 'app', path: '/app/reports/journal', label: 'Jurnal', icon: ScrollText, order: 320, group: 'Laporan' },
    { area: 'admin', path: '/admin/lock-date', label: 'Tanggal kunci', icon: Lock, order: 85 },
    { area: 'app', path: '/app/opening-balances', label: 'Saldo awal', icon: Scale, order: 120, group: 'Akuntansi' },
  ],
  commands: [
    { id: 'ledger.journal.new', area: 'app', label: 'Jurnal umum baru', group: 'Akuntansi', keywords: ['jurnal', 'penyesuaian', 'koreksi'], shortcut: 'shift+j', icon: Plus, href: '/app/journals/new' },
    { id: 'ledger.account.new', area: 'app', label: 'Akun baru', group: 'Akuntansi', keywords: ['akun', 'coa', 'perkiraan'], icon: Plus, href: '/app/accounts?new=1' },
  ],
})

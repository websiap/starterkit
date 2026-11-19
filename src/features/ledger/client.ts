import { ListTree, Plus } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/accounts', label: 'Daftar akun', icon: ListTree, order: 100, group: 'Akuntansi' },
  ],
  commands: [
    { id: 'ledger.account.new', area: 'app', label: 'Akun baru', group: 'Akuntansi', keywords: ['akun', 'coa', 'perkiraan'], icon: Plus, href: '/app/accounts?new=1' },
  ],
})

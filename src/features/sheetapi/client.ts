import { Home, KeyRound, Sheet, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/accounts', label: 'Akun Google', icon: Users, order: 10 },
    { area: 'app', path: '/app/tokens', label: 'Token API', icon: KeyRound, order: 20 },
    { area: 'app', path: '/app/spreadsheets', label: 'Spreadsheet', icon: Sheet, order: 30 },
  ],
  commands: [
    { id: 'sheetapi.accounts', area: 'app', label: 'Kelola akun Google', icon: Users, href: '/app/accounts' },
    { id: 'sheetapi.tokens', area: 'app', label: 'Kelola token API', icon: KeyRound, href: '/app/tokens' },
    { id: 'sheetapi.spreadsheets', area: 'app', label: 'Lihat spreadsheet', icon: Sheet, href: '/app/spreadsheets' },
  ],
})

import { Home } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { loadMe } from './app/me'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
  ],
  session: (user) => loadMe(user !== null),
})

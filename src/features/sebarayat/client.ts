import { Home } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Ringkasan', icon: Home, order: 0 },
  ],
})

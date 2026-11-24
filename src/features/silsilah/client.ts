import { Network } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Pohon', icon: Network, order: 0 },
  ],
})

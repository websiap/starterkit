import { LockKeyhole } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Brankas', icon: LockKeyhole, order: 0 },
  ],
})

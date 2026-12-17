import { Globe } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'app', path: '/app/situs', label: 'Situs', icon: Globe, order: 0 }],
})

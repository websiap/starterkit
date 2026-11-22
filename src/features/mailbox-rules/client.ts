import { ListFilter } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/rules', label: 'Aturan', icon: ListFilter, order: 52 }],
})

import { FileText } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/notes', label: 'Catatan', icon: FileText, order: 20 },
  ],
})

import { AtSign, Inbox } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/mail', label: 'Surat', icon: Inbox, order: 10 },
    { area: 'app', path: '/app/aliases', label: 'Alamat', icon: AtSign, order: 20 },
  ],
})

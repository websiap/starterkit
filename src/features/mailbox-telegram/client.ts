import { Send } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [{ area: 'admin', path: '/admin/telegram', label: 'Telegram', icon: Send, order: 55 }],
})

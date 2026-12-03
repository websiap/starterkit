import { BookOpen, Bot, Boxes, Inbox, MessagesSquare, Rocket } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { StaffHeader } from './app/StaffHeader'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Inbox', icon: Inbox, order: 0 },
    { area: 'app', path: '/app/masukan', label: 'Masukan', icon: MessagesSquare, order: 1 },
    { area: 'app', path: '/app/bantuan', label: 'Bantuan', icon: BookOpen, order: 2 },
    { area: 'app', path: '/app/rilis', label: 'Rilis', icon: Rocket, order: 3 },
    { area: 'admin', path: '/admin/feedback/produk', label: 'Produk', icon: Boxes, order: 10 },
    { area: 'admin', path: '/admin/feedback/ai', label: 'Asisten AI', icon: Bot, order: 11 },
  ],
  header: { app: StaffHeader, admin: StaffHeader },
})

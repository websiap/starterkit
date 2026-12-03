import { Bot, Boxes, Inbox } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { StaffHeader } from './app/StaffHeader'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Inbox', icon: Inbox, order: 0 },
    // Everything else of a product (posts, help, changelog, its settings) is a section of its workspace.
    { area: 'app', path: '/app/produk', label: 'Produk', icon: Boxes, order: 1 },
    { area: 'admin', path: '/admin/feedback/ai', label: 'Asisten AI', icon: Bot, order: 11 },
  ],
  header: { app: StaffHeader, admin: StaffHeader },
})

import { BookOpen, Bot, Inbox, LayoutDashboard, LifeBuoy, Package, Plug, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Ringkasan', icon: LayoutDashboard, order: 10 },
    { area: 'app', path: '/app/inbox', label: 'Kotak Masuk', icon: Inbox, order: 15 },
    { area: 'app', path: '/app/leads', label: 'Prospek', icon: Users, order: 20 },
    { area: 'app', path: '/app/tickets', label: 'Tiket', icon: LifeBuoy, order: 25 },
    { area: 'app', path: '/app/kb', label: 'Basis Pengetahuan', icon: BookOpen, order: 30, group: 'Pengetahuan & Produk' },
    { area: 'app', path: '/app/catalog', label: 'Katalog', icon: Package, order: 35, group: 'Pengetahuan & Produk' },
    { area: 'app', path: '/app/agent', label: 'Agen Saya', icon: Bot, order: 50, group: 'Agen & Otomasi' },
    { area: 'admin', path: '/admin/sapabot/channels', label: 'Koneksi Kanal', icon: Plug, order: 20 },
  ],
})

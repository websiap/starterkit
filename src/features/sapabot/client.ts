import {
  BarChart3,
  BookOpen,
  Bot,
  DollarSign,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  MessageSquareReply,
  Package,
  Plug,
  Users,
} from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Ringkasan', icon: LayoutDashboard, order: 10 },
    { area: 'app', path: '/app/inbox', label: 'Kotak Masuk', icon: Inbox, order: 15 },
    { area: 'app', path: '/app/leads', label: 'Prospek', icon: Users, order: 20 },
    { area: 'app', path: '/app/tickets', label: 'Tiket', icon: LifeBuoy, order: 25 },
    { area: 'app', path: '/app/campaigns', label: 'Kampanye', icon: Megaphone, order: 30 },
    { area: 'app', path: '/app/agent', label: 'Agen Saya', icon: Bot, order: 40, group: 'Agen AI' },
    { area: 'app', path: '/app/replies', label: 'Balasan Otomatis', icon: MessageSquareReply, order: 42, group: 'Agen AI' },
    { area: 'app', path: '/app/kb', label: 'Basis Pengetahuan', icon: BookOpen, order: 45, group: 'Agen AI' },
    { area: 'app', path: '/app/catalog', label: 'Katalog Produk', icon: Package, order: 50, group: 'Agen AI' },
    { area: 'admin', path: '/admin/sapabot/channels', label: 'Koneksi Kanal', icon: Plug, order: 55, group: 'Agen AI' },
    { area: 'app', path: '/app/insights', label: 'Wawasan & Perbaikan', icon: BarChart3, order: 60, group: 'Laporan' },
    { area: 'admin', path: '/admin/sapabot/costs', label: 'Biaya AI', icon: DollarSign, order: 65, group: 'Laporan' },
  ],
})

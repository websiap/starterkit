import {
  BarChart3,
  BookOpen,
  Bot,
  DollarSign,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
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
    { area: 'app', path: '/app/kb', label: 'Pengetahuan & Katalog', icon: BookOpen, order: 30, group: 'Agen & Otomasi' },
    { area: 'app', path: '/app/agent', label: 'Agen Saya', icon: Bot, order: 35, group: 'Agen & Otomasi' },
    { area: 'app', path: '/app/insights', label: 'Wawasan & Perbaikan', icon: BarChart3, order: 40, group: 'Agen & Otomasi' },
    { area: 'app', path: '/app/campaigns', label: 'Kampanye', icon: Megaphone, order: 45, group: 'Agen & Otomasi' },
    { area: 'admin', path: '/admin/sapabot/channels', label: 'Koneksi Kanal', icon: Plug, order: 20 },
    { area: 'admin', path: '/admin/sapabot/costs', label: 'Statistik & Biaya', icon: DollarSign, order: 25 },
  ],
})

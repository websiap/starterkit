import { BookMarked, ExternalLink, Home, Mic2 } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Ringkasan', icon: Home, order: 0, group: 'Utama' },
    { area: 'admin', path: '/admin/sebarayat/ayat', label: 'Ayat pilihan', icon: BookMarked, order: 10, group: 'Konten' },
    { area: 'admin', path: '/admin/sebarayat/qari', label: 'Qari & audio', icon: Mic2, order: 15, group: 'Konten' },
  ],
  links: [
    { area: 'app', label: 'Buka editor publik', href: '/', icon: ExternalLink },
  ],
})

import { Clock, Images, Landmark, MonitorPlay, Presentation, Timer, Tv } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/mizwala/waktu', label: 'Waktu sholat', icon: Clock, order: 20 },
    { area: 'admin', path: '/admin/mizwala/layar', label: 'Layar', icon: Tv, order: 21 },
    { area: 'admin', path: '/admin/mizwala/tampilan', label: 'Tampilan', icon: MonitorPlay, order: 22 },
    { area: 'admin', path: '/admin/mizwala/fase', label: 'Fase ibadah', icon: Timer, order: 23 },
    { area: 'admin', path: '/admin/mizwala/slide', label: 'Slide', icon: Presentation, order: 24 },
    { area: 'admin', path: '/admin/mizwala/media', label: 'Media', icon: Images, order: 25 },
    { area: 'admin', path: '/admin/mizwala/info', label: 'Info masjid', icon: Landmark, order: 26 }],
})

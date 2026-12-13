import { BookOpen, CalendarHeart, Clock, Images, Volume2, Landmark, MonitorPlay, Presentation, Timer, Tv } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import BackupNote from '@/features/mizwala/admin/BackupNote'

export default defineClient({
  nav: [
    // Grouped by what a mosque officer comes to do: check the screens, change what they show, set prayer times,
    // adjust the look. The starter's pages join these groups in src/project/config.ts.
    { area: 'admin', path: '/admin/mizwala/layar', label: 'Layar', icon: Tv, order: 21, group: 'Utama' },
    { area: 'admin', path: '/admin/mizwala/slide', label: 'Slide', icon: Presentation, order: 30, group: 'Isi layar' },
    { area: 'admin', path: '/admin/mizwala/info', label: 'Info masjid', icon: Landmark, order: 31, group: 'Isi layar' },
    { area: 'admin', path: '/admin/mizwala/musiman', label: 'Ramadhan & qurban', icon: CalendarHeart, order: 33, group: 'Isi layar' },
    { area: 'admin', path: '/admin/mizwala/media', label: 'Media', icon: Images, order: 32, group: 'Isi layar' },
    { area: 'admin', path: '/admin/mizwala/waktu', label: 'Waktu sholat', icon: Clock, order: 40, group: 'Sholat' },
    { area: 'admin', path: '/admin/mizwala/fase', label: 'Fase ibadah', icon: Timer, order: 41, group: 'Sholat' },
    { area: 'admin', path: '/admin/mizwala/audio', label: 'Audio', icon: Volume2, order: 42, group: 'Sholat' },
    { area: 'admin', path: '/admin/mizwala/tampilan', label: 'Tampilan layar', icon: MonitorPlay, order: 50, group: 'Pengaturan' }],
  links: [{ area: 'admin', href: '/panduan', label: 'Panduan layar', icon: BookOpen }],
  backupNote: BackupNote,
})

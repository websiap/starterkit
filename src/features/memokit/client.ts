import { BookOpen, Brain, Folder, KeyRound, Network, Settings2, ShieldBan } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Memori', icon: Brain, order: 10 },
    { area: 'app', path: '/app/spaces', label: 'Ruang', icon: Folder, order: 20 },
    { area: 'app', path: '/app/docs', label: 'Dokumen', icon: BookOpen, order: 30 },
    { area: 'app', path: '/app/graph', label: 'Graf & relasi', icon: Network, order: 40 },
    { area: 'app', path: '/app/tombstones', label: 'Daftar Tolak', icon: ShieldBan, order: 50 },
    { area: 'app', path: '/app/maintenance', label: 'Perawatan', icon: Settings2, order: 60 },
    { area: 'app', path: '/app/api-keys', label: 'Kunci API', icon: KeyRound, order: 70 },
  ],
})

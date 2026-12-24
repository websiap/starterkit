import { ClipboardList, Library, MonitorPlay, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { BackupNote } from './app/BackupNote'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Pengawasan', icon: MonitorPlay, order: 0 },
    { area: 'app', path: '/app/ujian', label: 'Ujian', icon: ClipboardList, order: 5 },
    { area: 'app', path: '/app/soal', label: 'Bank soal', icon: Library, order: 10 },
    { area: 'app', path: '/app/peserta', label: 'Peserta', icon: Users, order: 15 },
  ],
  backupNote: BackupNote,
})

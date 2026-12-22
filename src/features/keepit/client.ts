import { KeyRound } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { BackupNote } from './app/BackupNote'

// `/app` keeps the sidebar entry "Beranda" of the starter's `home` plugin; the page itself is ours (ProjectConfig `replace`).
export default defineClient({
  nav: [{ area: 'app', path: '/app/api-keys', label: 'Kunci API', icon: KeyRound, order: 10 }],
  backupNote: BackupNote,
})

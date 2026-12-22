import { Bookmark, KeyRound, Sparkles, Upload } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { BackupNote } from './app/BackupNote'

// `/app` keeps the sidebar entry "Beranda" of the starter's `home` plugin; the page itself is ours (ProjectConfig `replace`).
export default defineClient({
  nav: [
    { area: 'app', path: '/app/bookmarks', label: 'Bookmark', icon: Bookmark, order: 5 },
    { area: 'app', path: '/app/import', label: 'Impor', icon: Upload, order: 7 },
    { area: 'app', path: '/app/api-keys', label: 'Kunci API', icon: KeyRound, order: 10 },
    { area: 'admin', path: '/admin/keepit/ai', label: 'AI', icon: Sparkles, order: 40 },
  ],
  backupNote: BackupNote,
})

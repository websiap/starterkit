import { FileDown, FileUp, LockKeyhole, ShieldCheck, Smartphone } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { LockButton } from './app/LockButton'
import { lock } from './app/session'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Brankas', icon: LockKeyhole, order: 0 },
    { area: 'app', path: '/app/connect', label: 'Hubungkan aplikasi', icon: Smartphone, order: 10 },
    { area: 'app', path: '/app/import', label: 'Impor data', icon: FileUp, order: 20 },
    { area: 'app', path: '/app/export', label: 'Ekspor data', icon: FileDown, order: 21 },
    { area: 'app', path: '/app/security', label: 'Keamanan', icon: ShieldCheck, order: 30 },
  ],
  header: { app: LockButton },
  session: user => { if (!user) lock() },
  logout: async (_user, next) => {
    const done = await next()
    if (done) lock()
    return done
  },
})

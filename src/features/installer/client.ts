import { AppWindow, Boxes, Cloud, Home, PackagePlus, Rocket } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { forgetMember } from './deploy/connections'

export default defineClient({
  // Cloudflare tokens kept in this browser, and the vault's key here (deploy/connections.ts), go with the session.
  logout: async (user, next) => {
    const done = await next()
    if (done) forgetMember(String(user.id))
    return done
  },
  nav: [
    { area: 'app', path: '/app', label: 'Aplikasi saya', shortLabel: 'Aplikasi', icon: AppWindow, order: 0 },
    { area: 'app', path: '/app/pasang', label: 'Pasang aplikasi', shortLabel: 'Pasang', icon: PackagePlus, order: 10 },
    { area: 'app', path: '/app/akun', label: 'Akun Cloudflare', shortLabel: 'Akun', icon: Cloud, order: 20 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: Home, order: 0, group: 'Installer' },
    { area: 'admin', path: '/admin/rilis', label: 'Rilis', icon: Rocket, order: 5, group: 'Installer' },
    { area: 'admin', path: '/admin/pemasangan', label: 'Pemasangan', icon: Boxes, order: 6, group: 'Installer' },
  ],
})

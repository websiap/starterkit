import { Home, ImageUp, LayoutGrid, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import Layout from './app/Layout'
import { forgetOffline, keepDataWhenOffline, offlineSession, rememberSession, startOffline, translateNetworkErrors } from './app/offline'

// The /app area is the plugin's own layout (rooms in the sidebar, a bottom navigation on phones). Pengelolaan's pages
// keep the starter's layout, whose "Menu" leads back to the app; Anggota is the plugin's. The hooks make the app
// installable and readable offline (app/offline.ts, public/sw.js).
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/ruang', label: 'Semua ruang', icon: LayoutGrid, order: 10 },
    { area: 'admin', path: '/admin/anggota', label: 'Anggota', icon: Users, order: 10 },
    { area: 'admin', path: '/admin/aplikasi', label: 'Logo & aplikasi', icon: ImageUp, order: 15 },
  ],
  layout: { app: Layout },
  start: (area) => {
    translateNetworkErrors()
    keepDataWhenOffline()
    if (area === 'app') void startOffline().catch((error: unknown) => console.warn('Mode offline belum siap.', error))
  },
  session: (user) => rememberSession(user).catch((error: unknown) => console.warn('Salinan offline gagal disimpan.', error)),
  offlineUser: async (area) => area === 'app' ? await offlineSession().catch(() => null) : null,
  logout: async (_user, next) => {
    const out = await next()
    if (out) await forgetOffline()
    return out
  },
})

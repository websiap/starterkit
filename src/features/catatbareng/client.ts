import { ChartNoAxesCombined, LayoutDashboard, ReceiptText, Tags } from 'lucide-react'
import { toast } from 'sonner'
import { defineClient } from '@/ui/pages'
import { queryClient } from '@/ui/shared'
import { logoutWithOfflineGuard, markOfflineSessionExpired, readOfflineState, registerOfflineWorker, retainOfflineIdentity } from './offline'

// `home` is disabled in this project: this plugin serves /app and /admin, so it lists them too. The hooks keep the
// /app shell usable offline (docs/catatbareng/SPEC.md).
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Pengeluaran', icon: ReceiptText, order: 0 },
    { area: 'app', path: '/app/summary', label: 'Ringkasan', icon: ChartNoAxesCombined, order: 1 },
    { area: 'app', path: '/app/categories', label: 'Kategori', icon: Tags, order: 2 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
  ],
  start: (area) => {
    if (area === 'app') void registerOfflineWorker().catch((error) => toast.error(`Mode offline belum siap: ${error instanceof Error ? error.message : 'Penyimpanan gagal.'}`))
  },
  // Keep the signed-in identity for offline use; an ended session marks the local copy expired.
  session: async (user) => {
    if (user && !user.must_change_password) await retainOfflineIdentity(user)
    else {
      const local = await readOfflineState()
      if (local) await markOfflineSessionExpired(local.user.id)
    }
  },
  offlineUser: async (area) => {
    if (area !== 'app') return null
    const local = await readOfflineState()
    return !local || local.sessionExpired || local.user.must_change_password ? null : local.user
  },
  logout: async (user, next) => {
    const exited = await logoutWithOfflineGuard(user.id,
      (count) => window.confirm(`${count} catatan belum terkirim. Buang catatan lokal dan keluar? Pilih Batal untuk tetap menyimpannya.`),
      async () => { if (!await next()) throw new Error('Keluar dibatalkan.') })
    if (exited) queryClient.clear()
    return exited
  },
})

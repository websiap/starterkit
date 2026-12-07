/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'

// `/admin`: the operator's home.
export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  return <div className="max-w-2xl space-y-3">
    <h1 className="text-3xl font-semibold tracking-tight">Halo, {user.username}.</h1>
    <p className="text-muted-foreground">Installer tidak menyimpan rahasia aplikasi dan tidak bisa membaca token pengguna (token yang disinkronkan dienkripsi di browser mereka): aplikasi pengguna berjalan di akun Cloudflare masing-masing. Rilis diunggah oleh alur kerja rilis ke bucket R2 installer.</p>
  </div>
}

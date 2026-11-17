/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'

// `/app` and `/admin`: the operator's side of the installer. Nothing about installations is stored here.
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <div className="max-w-2xl space-y-3">
    <h1 className="text-3xl font-semibold tracking-tight">Halo, {user.username}.</h1>
    <p className="text-muted-foreground">Installer tidak menyimpan pengguna, token, maupun daftar pemasangan: semuanya ada di akun Cloudflare masing-masing pengguna. Rilis aplikasi diunggah oleh alur kerja rilis ke bucket R2 installer.</p>
    <p><a className="underline" href="/">Buka halaman installer</a></p>
  </div>
}

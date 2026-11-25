/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-2">
    <p className="text-xs font-semibold tracking-[0.2em] text-primary">APLIKASI</p>
    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Halo, {user.display_name || user.username}.</h1>
    <p className="text-muted-foreground">Tambahkan halaman fitur di <code>src/features/&lt;nama&gt;/routes/app</code>.</p>
  </div>
}

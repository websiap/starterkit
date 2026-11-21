/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'

// The team home or the member home, chosen from the domain profile (phases 1–2). A greeting until then.
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-1">
    <h1 className="text-2xl font-semibold tracking-tight">Beranda</h1>
    <p className="text-sm text-muted-foreground">Halo, {user.display_name || user.username}.</p>
  </div>
}

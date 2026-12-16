/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'

// Beranda (SPEC 13). Stats, the store link, and the setup checklist arrive in phase 8.
export default function Beranda() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-1">
    <h1 className="text-2xl font-semibold tracking-tight">Beranda</h1>
    <p className="text-sm text-muted-foreground">Halo, {user.display_name || user.username}.</p>
  </div>
}

/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import { Card, CardContent } from '@/ui/components/card'
import type { Workspace } from '@/ui/shared'
import Dashboard from '@/features/infaqlink/admin/Dashboard'

/** Beranda, at /app and /admin (the areas are combined): the donation summary for admins; others have nothing to manage. */
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  if (user.role === 'admin') return <Dashboard />
  return <div className="space-y-6">
    <h1 className="text-3xl font-semibold tracking-tight">Halo, {user.display_name?.trim() || user.username}.</h1>
    <Card><CardContent><p className="text-sm text-muted-foreground">Infaq dikelola oleh admin. Akun ini tidak punya halaman pengelolaan.</p></CardContent></Card>
  </div>
}

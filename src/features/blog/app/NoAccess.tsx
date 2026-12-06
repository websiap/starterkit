/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import { Card, CardContent } from '@/ui/components/card'
import type { Workspace } from '@/ui/shared'

/** `/app`, where only an account that is not an admin stays: the blog is written from /admin. */
export default function NoAccess() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-6">
    <h1 className="text-2xl font-semibold tracking-tight">Halo, {user.username}.</h1>
    <Card><CardContent><p className="text-sm text-muted-foreground">Akun ini belum punya akses ke blog. Artikel dan halaman dikelola oleh admin.</p></CardContent></Card>
  </div>
}

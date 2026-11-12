/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import { Card, CardContent } from '@/ui/components/card'
import type { Workspace } from '@/ui/shared'

/** Seen only by accounts that are not admins: the bridge is managed from /admin, so there is nothing to do here. */
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-8">
    <div className="space-y-2">
      <p className="text-xs font-semibold tracking-[0.2em] text-primary">QRIS BRIDGE</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Halo, {user.username}.</h1>
    </div>
    <Card><CardContent>
      <p className="text-sm text-muted-foreground">Akun ini belum punya akses ke bridge. Merchant dan tagihan dikelola oleh admin.</p>
    </CardContent></Card>
  </div>
}

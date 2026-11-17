/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import type { Workspace } from '@/ui/shared'
import { BridgeOverview } from '@/features/gb/overview/admin/BridgeOverview'

/**
 * Beranda, at /admin for admins, who run the bridge: its state and a way to the merchants. Also the page of /app, where
 * only an account that is not an admin stays (the bridge is managed by admins).
 */
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  if (user.role !== 'admin') return <div className="space-y-8">
    <div className="space-y-2">
      <p className="text-xs font-semibold tracking-[0.2em] text-primary">QRIS BRIDGE</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Halo, {user.username}.</h1>
    </div>
    <Card><CardContent>
      <p className="text-sm text-muted-foreground">Akun ini belum punya akses ke bridge. Merchant dan tagihan dikelola oleh admin.</p>
    </CardContent></Card>
  </div>
  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Beranda</h1><p className="text-sm text-muted-foreground">Halo, {user.username}. Pantau bridge dan kelola merchant dari sini.</p></div>
    <BridgeOverview />
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Merchant</CardTitle><CardDescription>Buat merchant, sambungkan outlet GoBiz, kelola kunci API, tagihan, dan callback.</CardDescription></CardHeader>
      <CardFooter className="gap-2">
        <Button asChild><Link to="/admin/merchants">Kelola merchant<ArrowRight /></Link></Button>
        <Button asChild variant="outline"><a href="/panduan" target="_blank" rel="noreferrer">Panduan API</a></Button>
      </CardFooter>
    </Card>
  </div>
}

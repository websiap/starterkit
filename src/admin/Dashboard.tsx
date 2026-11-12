/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import type { UserStats } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { type Workspace } from '@/ui/shared'
import { BridgeOverview } from '@/features/overview/admin/BridgeOverview'

const TILES: { key: keyof UserStats; label: string }[] = [
  { key: 'total', label: 'Total pengguna' },
  { key: 'admins', label: 'Admin' },
  { key: 'inactive', label: 'Nonaktif' },
  { key: 'mustChange', label: 'Wajib ganti sandi' },
]

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const { data: stats, error: failure } = useQuery<UserStats>({ queryKey: ['/api/admin/users/stats'] })
  const error = failure?.message
  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1><p className="text-sm text-muted-foreground">Halo, {user.username}. Pantau bridge, kelola merchant dan akun dari sini.</p></div>
    <BridgeOverview />
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Merchant</CardTitle><CardDescription>Buat merchant, sambungkan outlet GoBiz, kelola kunci API, tagihan, dan callback.</CardDescription></CardHeader>
      <CardFooter className="gap-2">
        <Button asChild><Link to="/admin/merchants">Kelola merchant<ArrowRight /></Link></Button>
        <Button asChild variant="outline"><a href="/panduan" target="_blank" rel="noreferrer">Panduan API</a></Button>
      </CardFooter>
    </Card>
    <h2 className="pt-2 text-lg font-semibold tracking-tight">Pengguna</h2>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {TILES.map(({ key, label }) => <Card key={key}>
        <CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-3xl tabular-nums">{stats ? stats[key] : error ? '–' : <Skeleton className="h-9 w-16" />}</CardTitle></CardHeader>
      </Card>)}
    </div>
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Kelola akun</CardTitle><CardDescription>Buat akun dengan kata sandi sementara, ubah peran, nonaktifkan, atau hapus akun.</CardDescription></CardHeader>
      <CardFooter><Button asChild><Link to="/admin/users">Kelola pengguna<ArrowRight /></Link></Button></CardFooter>
    </Card>
  </div>
}

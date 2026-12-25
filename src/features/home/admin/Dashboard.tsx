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
import { roleTitle } from '@/app.config'
import { t } from '@/locale'

const TILES: { key: keyof UserStats; label: string }[] = [
  { key: 'total', label: t('Total pengguna') },
  { key: 'admins', label: roleTitle('admin') },
  { key: 'inactive', label: t('Nonaktif') },
  { key: 'mustChange', label: t('Wajib ganti sandi') },
]

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const { data: stats, error: failure } = useQuery<UserStats>({ queryKey: ['/api/admin/users/stats'] })
  const error = failure?.message
  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">{t('Dashboard')}</h1><p className="text-sm text-muted-foreground">{t('Halo, {name}. Kelola akun dan pengaturan aplikasi dari sini.', { name: user.display_name || user.username })}</p></div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {TILES.map(({ key, label }) => <Card key={key}>
        <CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-3xl tabular-nums">{stats ? stats[key] : error ? '–' : <Skeleton className="h-9 w-16" />}</CardTitle></CardHeader>
      </Card>)}
    </div>
    <Card className="max-w-xl">
      <CardHeader><CardTitle>{t('Pengguna')}</CardTitle><CardDescription>{t('Buat akun dengan kata sandi sementara, ubah peran, nonaktifkan, atau hapus akun.')}</CardDescription></CardHeader>
      <CardFooter><Button asChild><Link to="/admin/users">{t('Kelola pengguna')}<ArrowRight /></Link></Button></CardFooter>
    </Card>
  </div>
}

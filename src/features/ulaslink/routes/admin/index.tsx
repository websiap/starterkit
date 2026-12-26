/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Nfc, Printer, QrCode, Store, Users } from 'lucide-react'
import type { UserStats } from '@/features/auth/contract'
import { activeOwners, type BusinessWithStats } from '@/features/ulaslink/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { type Workspace } from '@/ui/shared'
import { scanCountText } from '@/features/ulaslink/time'

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const { data: stats, error: failure } = useQuery<UserStats>({ queryKey: ['/api/admin/users/stats'] })
  const { data: businesses = [] } = useQuery<BusinessWithStats[]>({ queryKey: ['/api/businesses'] })
  const error = failure?.message

  const totalScans = businesses.reduce((acc, curr) => acc + (curr.scan_count || 0), 0)

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Super Admin Dashboard</h1>
        <p className="text-sm text-muted-foreground">Halo, {user.username}. Kelola bisnis, pemilik, NFC, dan cetak QR massal.</p>
      </div>

      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Link to="/admin/businesses" className="block group">
          <Card className="h-full group-hover:border-primary/50 transition-colors">
            <CardHeader className="p-4 sm:p-6">
              <CardDescription className="text-xs sm:text-sm">Total Bisnis</CardDescription>
              <CardTitle className="text-2xl sm:text-3xl tabular-nums flex items-baseline justify-between">
                <span>{businesses.length}</span>
                <span className="text-[10px] sm:text-xs font-normal text-primary hidden xs:inline group-hover:translate-x-0.5 transition-transform">&rarr;</span>
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>

        <Link to="/admin/businesses" className="block group">
          <Card className="h-full group-hover:border-primary/50 transition-colors">
            <CardHeader className="p-4 sm:p-6">
              <CardDescription className="text-xs sm:text-sm">Total Scan</CardDescription>
              <CardTitle className="text-2xl sm:text-3xl tabular-nums flex items-baseline justify-between">
                <span>{totalScans}</span>
                <span className="text-[10px] sm:text-xs font-normal text-primary hidden xs:inline group-hover:translate-x-0.5 transition-transform">&rarr;</span>
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>

        <Link to="/admin/users" className="block group">
          <Card className="h-full group-hover:border-primary/50 transition-colors">
            <CardHeader className="p-4 sm:p-6">
              <CardDescription className="text-xs sm:text-sm">Pemilik Aktif</CardDescription>
              <CardTitle className="text-2xl sm:text-3xl tabular-nums flex items-baseline justify-between">
                <span>{stats ? activeOwners(stats) : error ? '–' : <Skeleton className="h-8 w-12" />}</span>
                <span className="text-[10px] sm:text-xs font-normal text-primary hidden xs:inline group-hover:translate-x-0.5 transition-transform">&rarr;</span>
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>

        <Link to="/admin/users" className="block group">
          <Card className="h-full group-hover:border-primary/50 transition-colors">
            <CardHeader className="p-4 sm:p-6">
              <CardDescription className="text-xs sm:text-sm">Menunggu Aktivasi</CardDescription>
              <CardTitle className="text-2xl sm:text-3xl tabular-nums flex items-baseline justify-between">
                <span>{stats ? stats.mustChange : error ? '–' : <Skeleton className="h-8 w-12" />}</span>
                <span className="text-[10px] sm:text-xs font-normal text-primary hidden xs:inline group-hover:translate-x-0.5 transition-transform">&rarr;</span>
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Store className="size-5" /> Semua Bisnis
            </CardTitle>
            <CardDescription>Daftar seluruh bisnis klien, status review, dan kode QR.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild className="w-full">
              <Link to="/admin/businesses">Buka Daftar Bisnis <ArrowRight className="ml-2 size-4" /></Link>
            </Button>
          </CardFooter>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-5" /> Pengguna & Pemilik
            </CardTitle>
            <CardDescription>Undang pemilik baru, reset password, dan transfer bisnis.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild className="w-full">
              <Link to="/admin/users">Kelola Pemilik <ArrowRight className="ml-2 size-4" /></Link>
            </Button>
          </CardFooter>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Printer className="size-5" /> Cetak Batch QR
            </CardTitle>
            <CardDescription>Cetak 12/24/36 kode QR sekaligus dalam layout A4 siap cetak.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild variant="outline" className="w-full">
              <a href="/admin/qr/batch" target="_blank" rel="noreferrer">
                Buka Cetak Batch <ArrowRight className="ml-2 size-4" />
              </a>
            </Button>
          </CardFooter>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Nfc className="size-5" /> Tulis Tag NFC
            </CardTitle>
            <CardDescription>Tulis dan kunci URL UlasLink ke kartu atau stiker NTAG.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild variant="outline" className="w-full">
              <Link to="/admin/nfc-write">Tulis Tag NFC <ArrowRight className="ml-2 size-4" /></Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}

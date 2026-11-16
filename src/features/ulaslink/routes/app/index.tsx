/** @jsxImportSource react */
import { useOutletContext, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, QrCode, Store, ExternalLink } from 'lucide-react'
import type { Workspace } from '@/ui/shared'
import type { BusinessWithStats } from '@/features/ulaslink/contract'
import { relativeTime, scanCountText } from '@/features/ulaslink/time'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Badge } from '@/ui/components/badge'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const navigate = useNavigate()

  const { data: businesses = [], isLoading } = useQuery<BusinessWithStats[]>({
    queryKey: ['/api/businesses'],
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard Bisnis</h1>
          <p className="text-sm text-muted-foreground">
            Selamat datang, <span className="font-medium text-foreground">{user.username}</span>. Pantau statistik dan kelola profil ulasan Anda.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => navigate('/app/scan')}>
            <QrCode className="mr-2 size-4" /> Scan QR
          </Button>
          <Button onClick={() => navigate('/app/businesses/new')}>
            <Plus className="mr-2 size-4" /> Tambah Bisnis
          </Button>
        </div>
      </div>
      {/* Summary stats for member */}
      {!isLoading && businesses.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3">
          <Card className="p-4 sm:p-5">
            <CardDescription className="text-xs sm:text-sm">Bisnis Aktif</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums mt-1">{businesses.length}</CardTitle>
          </Card>
          <Card className="p-4 sm:p-5">
            <CardDescription className="text-xs sm:text-sm">Total Scan Masuk</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums mt-1">
              {businesses.reduce((acc, curr) => acc + (curr.scan_count || 0), 0)}
            </CardTitle>
          </Card>
          <Card className="p-4 sm:p-5 col-span-2 sm:col-span-1">
            <CardDescription className="text-xs sm:text-sm">Gating Aktif</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums mt-1">
              {businesses.filter((b) => b.gating_enabled).length}
            </CardTitle>
          </Card>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="animate-pulse">
              <CardHeader className="h-28 bg-muted/40" />
            </Card>
          ))}
        </div>
      ) : businesses.length === 0 ? (
        <Card className="text-center py-12">
          <CardContent className="space-y-4">
            <Store className="mx-auto size-12 text-muted-foreground/60" />
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">Belum ada bisnis</h3>
              <p className="text-sm text-muted-foreground">Mulai dengan menambahkan profil bisnis atau hubungkan stiker QR.</p>
            </div>
            <Button onClick={() => navigate('/app/businesses/new')}>
              <Plus className="mr-2 size-4" /> Tambah Bisnis Pertama
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {businesses.map((biz) => (
            <Card key={biz.id} className="hover:border-primary/50 transition-colors cursor-pointer" onClick={() => navigate(`/app/businesses/${biz.id}`)}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg truncate">{biz.name}</CardTitle>
                  <Badge variant={biz.gating_enabled ? 'default' : 'secondary'}>
                    {biz.gating_enabled ? 'Gating Aktif' : 'Direct Google'}
                  </Badge>
                </div>
                <CardDescription className="truncate">/{biz.slug}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/50 p-2.5 text-xs">
                  <div>
                    <span className="text-muted-foreground block">Total Scan</span>
                    <span className="font-semibold text-sm">{scanCountText(biz.scan_count)}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Scan Terakhir</span>
                    <span className="font-medium text-foreground">{relativeTime(biz.last_scan)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
                  <span>Rating min: {biz.rating_threshold}★</span>
                  <span className="flex items-center gap-1 hover:underline text-primary" onClick={(e) => { e.stopPropagation(); window.open(`/r/${biz.slug}`, '_blank'); }}>
                    Lihat ulasan <ExternalLink className="size-3" />
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

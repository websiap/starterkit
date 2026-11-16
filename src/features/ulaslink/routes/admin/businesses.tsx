/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Plus, Printer, QrCode, Search, Store } from 'lucide-react'
import type { BusinessWithStats } from '@/features/ulaslink/contract'
import { relativeTime, scanCountText } from '@/features/ulaslink/time'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'

export default function AdminBusinesses() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')

  const { data: businesses = [], isLoading } = useQuery<BusinessWithStats[]>({
    queryKey: ['/api/businesses'],
  })

  const filtered = businesses.filter((b) => {
    const q = search.toLowerCase().trim()
    if (!q) return true
    return (
      b.name.toLowerCase().includes(q) ||
      b.slug.toLowerCase().includes(q) ||
      (b.whatsapp_contact && b.whatsapp_contact.includes(q))
    )
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Semua Bisnis</h1>
          <p className="text-sm text-muted-foreground">
            Daftar seluruh bisnis terdaftar di sistem ({businesses.length} bisnis).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href="/admin/qr/batch" target="_blank" rel="noreferrer">
              <Printer className="mr-2 size-4" /> Cetak Batch QR
            </a>
          </Button>
          <Button size="sm" onClick={() => navigate('/app/businesses/new')}>
            <Plus className="mr-2 size-4" /> Tambah Bisnis
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 max-w-sm">
        <div className="relative w-full">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            placeholder="Cari nama bisnis, slug, atau no WA…"
            className="pl-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="animate-pulse">
              <CardHeader className="h-28 bg-muted/40" />
            </Card>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="text-center py-12">
          <CardContent className="space-y-4">
            <Store className="mx-auto size-12 text-muted-foreground/60" />
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">
                {search ? 'Tidak ada bisnis yang cocok' : 'Belum ada bisnis terdaftar'}
              </h3>
              <p className="text-sm text-muted-foreground">
                {search ? 'Coba ubah kata kunci pencarian.' : 'Tambahkan bisnis baru untuk memulai.'}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((biz) => (
            <Card
              key={biz.id}
              className="hover:border-primary/50 transition-colors cursor-pointer"
              onClick={() => navigate(`/app/businesses/${biz.id}`)}
            >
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

                <div className="text-xs text-muted-foreground space-y-1">
                  <div className="flex justify-between">
                    <span>Pemilik ID:</span>
                    <span className="font-mono text-foreground font-medium">#{biz.owner_id}</span>
                  </div>
                  {biz.qr_code && (
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1"><QrCode className="size-3" /> QR Fisik:</span>
                      <span className="font-mono text-foreground truncate max-w-[140px]">{biz.qr_code}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t">
                  <span>Rating min: {biz.rating_threshold}★</span>
                  <span
                    className="flex items-center gap-1 hover:underline text-primary"
                    onClick={(e) => {
                      e.stopPropagation()
                      window.open(`/r/${biz.slug}`, '_blank')
                    }}
                  >
                    Buka ulasan <ExternalLink className="size-3" />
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

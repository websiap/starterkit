/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'

// The data version the deployed Worker serves (public/api/v1/version.json). Data is not managed here: a new release is
// built with `bun run wilayah:build` and deployed (docs/wilayah/SPEC.md, "Build and data updates").
type Version = {
  version: string
  source: string
  source_edited: Record<'wilayah' | 'wilayah_kodepos', string | null>
  source_commits: Record<'wilayah' | 'wilayah_kodepos', string>
  counts: Record<'province' | 'regency' | 'district' | 'village' | 'postal_codes', number>
  attribution: string
}

const TILES: { key: keyof Version['counts']; label: string }[] = [
  { key: 'province', label: 'Provinsi' },
  { key: 'regency', label: 'Kabupaten/kota' },
  { key: 'district', label: 'Kecamatan' },
  { key: 'village', label: 'Desa/kelurahan' },
  { key: 'postal_codes', label: 'Kode pos' },
]
const number = new Intl.NumberFormat('id-ID')

export default function Dashboard() {
  const { data, error } = useQuery<Version>({ queryKey: ['/api/v1/version.json'] })
  return <div className="space-y-6">
    <PageHeader title="Data wilayah" description="Versi data yang sedang disajikan oleh API publik." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>Data wilayah belum tersedia: {error.message}</AlertDescription></Alert>}
    <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
      {TILES.map(({ key, label }) => <Card key={key}>
        <CardHeader><CardDescription>{label}</CardDescription>
          <CardTitle className="text-2xl tabular-nums">{data ? number.format(data.counts[key]) : error ? '–' : <Skeleton className="h-8 w-16" />}</CardTitle>
        </CardHeader>
      </Card>)}
    </div>
    <Card>
      <CardHeader><CardTitle>Rilis data</CardTitle><CardDescription>{data?.source ?? '…'}</CardDescription></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          <dt className="text-muted-foreground">Versi</dt><dd className="font-mono break-all">{data?.version ?? '…'}</dd>
          <dt className="text-muted-foreground">Wilayah (cahyadsn/wilayah)</dt>
          <dd className="break-all">{data ? `${data.source_edited.wilayah ?? '–'} · commit ${data.source_commits.wilayah.split('@')[1]?.slice(0, 12)}` : '…'}</dd>
          <dt className="text-muted-foreground">Kode pos (cahyadsn/wilayah_kodepos)</dt>
          <dd className="break-all">{data ? `${data.source_edited.wilayah_kodepos ?? '–'} · commit ${data.source_commits.wilayah_kodepos.split('@')[1]?.slice(0, 12)}` : '…'}</dd>
        </dl>
        <p className="text-muted-foreground">
          Data diperbarui lewat build dan deploy, bukan dari halaman ini: ubah commit sumber di
          <code className="mx-1">scripts/wilayah/sources.json</code>, jalankan
          <code className="mx-1">bun run wilayah:data</code> dan <code className="mx-1">bun run wilayah:build</code>, lalu deploy.
          Untuk kembali ke data sebelumnya, kembalikan versi Worker sebelumnya di Cloudflare.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><a href="/dokumentasi" target="_blank" rel="noreferrer">Dokumentasi API<ExternalLink /></a></Button>
          <Button asChild variant="outline"><a href="/atribusi" target="_blank" rel="noreferrer">Atribusi data<ExternalLink /></a></Button>
        </div>
      </CardContent>
    </Card>
  </div>
}

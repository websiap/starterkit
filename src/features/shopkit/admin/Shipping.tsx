/** @jsxImportSource react */
// Pengaturan > Pengiriman. For now the region data the address search and rates use; couriers join next.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { RegionStatus } from '@/features/shopkit/region-data'
import { formatNumber } from '@/features/shopkit/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { Field } from './fields'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'

const API = '/api/admin/shopkit/regions'
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function Shipping() {
  const { data, error } = useQuery<RegionStatus>({ queryKey: [API] })
  return <div className="space-y-6">
    <SectionNav label="Pengaturan" links={SETTINGS_LINKS} />
    <PageHeader title="Pengiriman" description="Data wilayah untuk alamat dan ongkos kirim. Pengaturan kurir menyusul." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && <RegionCard status={data} />}
  </div>
}

function RegionCard({ status }: { status: RegionStatus }) {
  const client = useQueryClient()
  const [syncing, setSyncing] = useState(false)
  const [source, setSource] = useState(status.source)
  const [sourceError, setSourceError] = useState('')
  const empty = status.counts.districts === 0

  async function sync() {
    setSyncing(true)
    try {
      const result = await request<{ changed: boolean; version: string | null }>(`${API}/sync`, 'POST')
      toast.success(result.changed ? `Data wilayah diperbarui ke versi ${result.version}.` : 'Data wilayah sudah yang terbaru.')
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyinkronkan data wilayah.') } finally { setSyncing(false) }
  }

  async function saveSource() {
    setSourceError('')
    try {
      client.setQueryData([API], await request<RegionStatus>(API, 'PUT', { source }))
      toast.success('Sumber data wilayah disimpan.')
    } catch (failure) {
      const errors = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> }).errors : undefined
      setSourceError(errors?.source ?? (failure instanceof Error ? failure.message : 'Gagal menyimpan.'))
    }
  }

  return <Card className="max-w-3xl">
    <CardHeader>
      <CardTitle>Data wilayah</CardTitle>
      <CardDescription>Provinsi, kabupaten/kota, kecamatan, dan kode pos, disalin dari aplikasi wilayah. Pencarian alamat dan ongkir memakai salinan ini, jadi checkout tidak bergantung pada aplikasi itu.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      {empty
        ? <Alert role="status"><AlertDescription>Data wilayah belum ada. Sinkronkan sekarang agar alamat toko dan pembeli bisa dicari.</AlertDescription></Alert>
        : <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Versi</dt><dd className="font-medium">{status.version}</dd></div>
          <div><dt className="text-muted-foreground">Dasar data</dt><dd>{status.dataSource || '–'}</dd></div>
          <div><dt className="text-muted-foreground">Isi</dt><dd>{formatNumber(status.counts.provinces)} provinsi, {formatNumber(status.counts.regencies)} kabupaten/kota, {formatNumber(status.counts.districts)} kecamatan, {formatNumber(status.counts.postalCodes)} kode pos</dd></div>
          <div><dt className="text-muted-foreground">Terakhir diperbarui</dt><dd>{status.syncedAt ? time.format(status.syncedAt) : '–'}{status.checkedAt && status.checkedAt !== status.syncedAt ? ` · dicek ${time.format(status.checkedAt)}` : ''}</dd></div>
        </dl>}
      <Button type="button" onClick={() => void sync()} disabled={syncing}><RefreshCw className={syncing ? 'animate-spin' : undefined} />{syncing ? 'Menyinkronkan…' : 'Sinkronkan sekarang'}</Button>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void saveSource() }}>
        <Field id="regionSource" label="Sumber data" error={sourceError} hint="Alamat aplikasi wilayah. Ganti hanya bila memakai salinan sendiri." className="min-w-72 flex-1 space-y-1.5">
          <Input id="regionSource" value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} />
        </Field>
        <Button type="submit" variant="outline" disabled={source === status.source}>Simpan sumber</Button>
      </form>
      {status.attribution && <p className="border-t pt-3 text-xs text-muted-foreground">{status.attribution}</p>}
    </CardContent>
  </Card>
}

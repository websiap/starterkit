/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Play, RefreshCw, Settings, Square } from 'lucide-react'
import type { AiStatus } from '@/features/keepit/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { queryClient, request } from '@/ui/shared'

const ENDPOINT = '/api/admin/keepit/ai'
const number = new Intl.NumberFormat('id-ID')

export default function Ai() {
  // Counting what is left reads all of it: not more often than this, and only while something happens.
  const { data, error } = useQuery<AiStatus>({ queryKey: [ENDPOINT], refetchInterval: query => (query.state.data?.running || (query.state.data?.enabled && query.state.data.unindexed) ? 60_000 : false) })
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')

  async function run(action: 'start' | 'stop' | 'rebuild') {
    setBusy(true)
    setFailure('')
    try {
      queryClient.setQueryData([ENDPOINT], await request<AiStatus>(ENDPOINT, 'POST', { action }))
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  return <div className="max-w-3xl space-y-6">
    <PageHeader title="AI" description="Tag otomatis, ringkasan, dan pencarian menurut makna dari Workers AI."
      actions={<Button variant="outline" asChild><Link to="/admin/settings"><Settings />Pengaturan</Link></Button>} />
    {(error || failure) && <Alert variant="destructive" role="alert"><AlertDescription>{failure || error?.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full" />}
    {data && <>
      {!data.enabled && <Alert role="status"><AlertDescription>AI belum menyala. Nyalakan “Pakai AI” di Pengaturan, bagian AI.</AlertDescription></Alert>}
      <Card><CardContent className="space-y-1">
        <h2 className="font-medium">Pemakaian hari ini</h2>
        <p className="text-2xl font-semibold tabular-nums">{number.format(data.used)} <span className="text-base font-normal text-muted-foreground">dari {number.format(data.perDay)} panggilan</span></p>
        <p className="text-sm text-muted-foreground">Dihitung ulang setiap pukul 00.00 UTC (07.00 WIB).</p>
        {data.exhausted && <p className="text-sm" role="status">Jatah neuron Cloudflare hari ini sudah habis. Sisanya dilanjutkan besok.</p>}
        {data.error && <p className="break-words text-sm text-destructive">Galat terakhir hari ini: {data.error}</p>}
      </CardContent></Card>
      <Card><CardContent className="space-y-3">
        <div className="space-y-1">
          <h2 className="font-medium">Bookmark lama</h2>
          <p className="text-sm text-muted-foreground">Bookmark dari sebelum AI menyala dan hasil impor tidak diproses sendiri. Prosesnya bertahap, paling banyak 80% dari batas harian, supaya bookmark baru tetap kebagian.</p>
        </div>
        <p role="status">{data.left ? `${number.format(data.left)} bookmark belum diproses.` : 'Semua bookmark sudah diproses.'}{data.running && ' Sedang berjalan.'}</p>
        {data.running
          ? <Button variant="outline" disabled={busy} onClick={() => void run('stop')}><Square />Hentikan</Button>
          : <Button disabled={busy || !data.enabled} onClick={() => void run('start')}><Play />Proses bookmark lama</Button>}
      </CardContent></Card>
      <Card><CardContent className="space-y-3">
        <div className="space-y-1">
          <h2 className="font-medium">Pencarian menurut makna</h2>
          <p className="text-sm text-muted-foreground">Semua bookmark diindeks sendiri dan tidak dihitung dalam batas panggilan. Pilih cara mencarinya di aplikasi. Bangun ulang hanya perlu setelah memulihkan backup.</p>
        </div>
        <p role="status">{!data.enabled ? 'Berjalan setelah AI menyala.' : data.unindexed ? `${number.format(data.unindexed)} bookmark menunggu diindeks.` : 'Semua bookmark sudah diindeks.'}</p>
        <Button variant="outline" disabled={busy || !data.enabled} onClick={() => void run('rebuild')}><RefreshCw />Bangun ulang indeks</Button>
      </CardContent></Card>
    </>}
  </div>
}

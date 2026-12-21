/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { PlugZap, Settings } from 'lucide-react'
import { toast } from 'sonner'
import type { BackupOverview, ConnectionTest } from '@/features/sitebackup/contract'
import { formatBytes } from '@/features/sites/app/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

// SPEC section 12: where site backups go. The bucket's settings live in Pengaturan > Backup situs (S3).

export default function BackupPage() {
  const { data, error } = useQuery<BackupOverview>({ queryKey: ['/api/backup'] })
  const [testing, setTesting] = useState(false)
  const storage = data?.storage

  async function test() {
    setTesting(true)
    try {
      const result = await request<Extract<ConnectionTest, { ok: true }>>('/api/backup/test', 'POST')
      toast.success(`Koneksi ke bucket berhasil (${result.ms} ms): tulis, periksa checksum, baca, dan hapus.`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Uji koneksi gagal.')
    } finally {
      setTesting(false)
    }
  }

  const share = storage && storage.limitBytes > 0 ? Math.min(100, Math.round((storage.usedBytes / storage.limitBytes) * 100)) : 0
  return <div className="space-y-6">
    <PageHeader title="Backup situs" description="Database dan wp-content setiap situs, disimpan di bucket S3-compatible milik Anda. Situs mengunggah langsung ke bucket."
      actions={<>
        <Button variant="outline" asChild><Link to="/admin/settings"><Settings />Pengaturan</Link></Button>
        <Button onClick={() => void test()} disabled={testing || !storage?.configured}><PlugZap />{testing ? 'Menguji…' : 'Uji koneksi'}</Button>
      </>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {storage && !storage.configured && <Alert role="status"><AlertDescription>
      Penyimpanan backup belum diatur. Di Pengaturan, bagian Backup situs (S3): isi endpoint, region, bucket, access key, dan secret key dari bucket privat khusus Jagawp, lalu tekan Uji koneksi di sini.
    </AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
    {storage && <Card className="min-w-0">
      <CardHeader><CardTitle>Penyimpanan</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {storage.configured
          ? <p className="flex flex-wrap items-center gap-2"><Badge variant="success">Diatur</Badge><span className="break-all text-muted-foreground">{storage.bucket} di {storage.endpoint}</span></p>
          : <Badge variant="secondary">Belum diatur</Badge>}
        <div className="space-y-1">
          <p>{formatBytes(storage.usedBytes)} dari {formatBytes(storage.limitBytes)} terpakai</p>
          <div className="h-2 overflow-hidden rounded bg-muted" role="progressbar" aria-label="Penyimpanan terpakai" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}>
            <div className={share >= 100 ? 'h-full bg-destructive' : 'h-full bg-primary'} style={{ width: `${share}%` }} />
          </div>
        </div>
        <p className="text-muted-foreground">Menyimpan {data.keep} backup terakhir per situs.</p>
      </CardContent>
    </Card>}
  </div>
}

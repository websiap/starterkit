/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PlugZap, Settings } from 'lucide-react'
import { toast } from 'sonner'
import type { BackupOverview, BackupSiteRow, ConnectionTest } from '@/features/sitebackup/contract'
import { ago, formatBytes, formatDateTime } from '@/features/sites/app/format'
import { SettingsDialog } from '@/features/sites/app/SettingsDialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

// SPEC section 12: where site backups go. The bucket's settings are edited in a dialog here (`SettingsDialog`) and in Pengaturan > Backup situs (S3).

export default function BackupPage() {
  const queryClient = useQueryClient()
  const { data, error } = useQuery<BackupOverview>({
    queryKey: ['/api/backup'],
    refetchInterval: query => query.state.data?.sites.some(site => site.running) ? 3000 : false,
  })
  const [testing, setTesting] = useState(false)
  const [editing, setEditing] = useState(false)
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
        <Button variant="outline" onClick={() => setEditing(true)}><Settings />Atur penyimpanan</Button>
        <Button onClick={() => void test()} disabled={testing || !storage?.configured}><PlugZap />{testing ? 'Menguji…' : 'Uji koneksi'}</Button>
      </>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {storage && !storage.configured && <Alert role="status"><AlertDescription>
      Penyimpanan backup belum diatur. Isi endpoint, region, bucket, access key, dan secret key dari bucket privat khusus Jagawp, lalu tekan Uji koneksi.
      <Button size="sm" className="mt-2" onClick={() => setEditing(true)}>Atur penyimpanan</Button>
    </AlertDescription></Alert>}
    {editing && <SettingsDialog section="sitebackup" title="Penyimpanan backup" refresh={['/api/backup']} onClose={() => setEditing(false)}
      description="Bucket S3-compatible milik Anda. Situs mengunggah langsung ke bucket; kuncinya tetap di dashboard dan tidak ditampilkan kembali."
      onDone={message => { setEditing(false); toast.success(`${message} Tekan Uji koneksi untuk memeriksanya.`) }} />}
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
    {data && <Card className="min-w-0">
      <CardHeader><CardTitle>Situs</CardTitle></CardHeader>
      <CardContent>
        {data.sites.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada situs yang terhubung.</p>
          : <Table>
            <TableHeader><TableRow>
              <TableHead>Situs</TableHead><TableHead className="hidden sm:table-cell">Backup terakhir</TableHead><TableHead className="hidden md:table-cell">Jadwal</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Penyimpanan</TableHead><TableHead className="text-right"><span className="sr-only">Aksi</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>{data.sites.map(site => <SiteRow key={site.id} site={site} ready={!!storage?.configured}
              onStarted={() => void queryClient.invalidateQueries({ queryKey: ['/api/backup'] })} />)}</TableBody>
          </Table>}
      </CardContent>
    </Card>}
  </div>
}

const SCHEDULE_LABEL = { off: 'Mati', daily: 'Harian', weekly: 'Mingguan' } as const

function SiteRow({ site, ready, onStarted }: { site: BackupSiteRow; ready: boolean; onStarted: () => void }) {
  const [starting, setStarting] = useState(false)
  async function start() {
    setStarting(true)
    try {
      await request(`/api/sites/${site.id}/backups`, 'POST')
      toast.success(`Backup ${site.name} dimulai.`)
      onStarted()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Backup tidak bisa dimulai.')
    } finally {
      setStarting(false)
    }
  }
  const status = site.running ? <Badge variant="warning">Berjalan</Badge>
    : site.last_status ? <span className="flex flex-wrap items-center gap-2">
      <Badge variant={site.last_status === 'done' ? 'success' : 'destructive'}>{site.last_status === 'done' ? 'Berhasil' : 'Gagal'}</Badge>
      <span className="text-xs text-muted-foreground" title={site.last_at ? formatDateTime(site.last_at) : undefined}>{ago(site.last_at)}</span>
    </span>
      : <span className="text-muted-foreground">Belum ada</span>
  return <TableRow>
    <TableCell className="min-w-0 whitespace-normal">
      <Link to={`/app/sites/${site.id}#backups`} className="break-words font-medium hover:underline">{site.name}</Link>
      <div className="mt-1 sm:hidden">{status}</div>
    </TableCell>
    <TableCell className="hidden whitespace-normal sm:table-cell">{status}</TableCell>
    <TableCell className="hidden md:table-cell">{SCHEDULE_LABEL[site.schedule]}</TableCell>
    <TableCell className="hidden text-right whitespace-nowrap tabular-nums sm:table-cell">{formatBytes(site.used_bytes)}</TableCell>
    <TableCell className="text-right"><Button size="sm" variant="outline" disabled={!ready || site.running || starting} onClick={() => void start()}>{starting ? 'Memulai…' : 'Backup'}</Button></TableCell>
  </TableRow>
}

/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { Download, Info, ShieldAlert } from 'lucide-react'
import type { BackupInfo } from '@/features/backup/contract'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { PasswordInput } from '@/ui/PasswordInput'
import { request, type Workspace } from '@/ui/shared'

const ENDPOINT = '/api/admin/backup'
const number = new Intl.NumberFormat('id-ID')

function size(bytes: number) {
  if (bytes < 1024) return `${number.format(bytes)} B`
  if (bytes < 1024 * 1024) return `${number.format(Math.round(bytes / 102.4) / 10)} KB`
  return `${number.format(Math.round(bytes / (1024 * 104.8576)) / 10)} MB`
}

/** Lets the browser download the file itself (streamed to disk), without leaving the page. */
function startDownload(ticket: string) {
  const link = document.createElement('a')
  link.href = `${ENDPOINT}/download?ticket=${encodeURIComponent(ticket)}`
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export default function Backup() {
  const { user } = useOutletContext<Workspace>()
  const { data, error: loadError } = useQuery<BackupInfo>({ queryKey: [ENDPOINT] })
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState(false)

  if (user.role !== 'admin') return <Alert variant="destructive" role="alert"><AlertDescription>Hanya admin yang dapat membuat backup.</AlertDescription></Alert>

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setStarted(false)
    try {
      const { ticket } = await request<{ ticket: string }>(`${ENDPOINT}/ticket`, 'POST', { password })
      setPassword('')
      startDownload(ticket)
      setStarted(true)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Gagal memulai backup.')
    } finally {
      setBusy(false)
    }
  }

  const excluded = new Set(data?.excludedRows ?? [])

  return <div className="mx-auto max-w-3xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Backup database</h1>
      <p className="text-sm text-muted-foreground">Unduh seluruh isi database sebagai satu file <code>.sql</code>. Buka dengan <code>sqlite3</code> atau DB Browser for SQLite, atau pakai untuk memindahkan data ke lingkungan lain.</p>
    </div>

    {/* Static notes, not live alerts: role="note" so screen readers do not announce them on load. */}
    <Alert role="note">
      <ShieldAlert aria-hidden />
      <AlertTitle>File ini berisi data sensitif</AlertTitle>
      <AlertDescription>
        {/* One paragraph: AlertDescription is a grid, so loose text and <code> would stack as separate rows. */}
        <p>Hash kata sandi semua pengguna dan pengaturan rahasia (terenkripsi) ikut tersimpan. Simpan file di tempat yang aman.
        Isinya hanya bisa dipakai bersama <code>AUTH_PEPPER</code> dan <code>SETTINGS_KEY</code> yang sama dengan server ini.</p>
      </AlertDescription>
    </Alert>

    <Card>
      <CardHeader>
        <CardTitle>Isi database</CardTitle>
        <CardDescription>{data ? `Ukuran saat ini ${size(data.sizeBytes)}.` : 'Memuat ukuran database…'}</CardDescription>
      </CardHeader>
      <CardContent>
        {loadError && <Alert variant="destructive" role="alert"><AlertDescription>{loadError.message}</AlertDescription></Alert>}
        {!data && !loadError && <Skeleton className="h-40 w-full" />}
        {data && <Table>
          <TableHeader><TableRow><TableHead>Tabel</TableHead><TableHead className="text-right">Baris</TableHead><TableHead>Di file backup</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.tables.map((table) => <TableRow key={table.name}>
              <TableCell className="font-mono text-sm">{table.name}</TableCell>
              <TableCell className="text-right tabular-nums">{number.format(table.rows)}</TableCell>
              <TableCell>{excluded.has(table.name) ? <Badge variant="secondary">Struktur saja</Badge> : <Badge variant="outline">Struktur + isi</Badge>}</TableCell>
            </TableRow>)}
          </TableBody>
        </Table>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <CardTitle>Unduh backup</CardTitle>
        <CardDescription>Masukkan kata sandi Anda untuk memulai. Selama backup dibuat, penyimpanan data lain ditahan sebentar.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit}><fieldset disabled={busy} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="backup-password">Kata sandi Anda</Label>
            <PasswordInput id="backup-password" name="password" autoComplete="current-password" required maxLength={128}
              value={password} onChange={(event) => { setPassword(event.target.value); setError('') }}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'backup-error' : undefined} />
            {error && <p id="backup-error" className="text-sm text-destructive" role="alert">{error}</p>}
          </div>
          <Button type="submit" disabled={!password}><Download />{busy ? 'Memeriksa…' : 'Unduh backup'}</Button>
          {started && <p className="text-sm text-muted-foreground" role="status">Unduhan dimulai. Jika tidak mulai dalam beberapa detik, ulangi.</p>}
        </fieldset></form>
      </CardContent>
    </Card>

    <Alert role="note">
      <Info aria-hidden />
      <AlertTitle>Memulihkan production</AlertTitle>
      <AlertDescription>
        Untuk mengembalikan database production setelah kesalahan, gunakan point-in-time recovery dari Cloudflare (hingga 30 hari ke belakang), bukan file ini.
      </AlertDescription>
    </Alert>
  </div>
}

/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { ChevronRight, Download, Info, ShieldAlert } from 'lucide-react'
import { roleLabel, you } from '@/app.config'
import { backupNotes } from '@/features/backup/admin/notes'
import type { BackupInfo, BackupMode } from '@/features/backup/contract'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { PasswordInput } from '@/ui/PasswordInput'
import { request, type Workspace } from '@/ui/shared'
import { clients } from '@/ui/clients'
import { LOCALE, t } from '@/locale'
import { rich } from '@/ui/rich'

const ENDPOINT = '/api/admin/backup'
const number = new Intl.NumberFormat(LOCALE)

function size(bytes: number) {
  if (bytes < 1024) return `${number.format(bytes)} B`
  if (bytes < 1024 * 1024) return `${number.format(Math.round(bytes / 102.4) / 10)} KB`
  return `${number.format(Math.round(bytes / (1024 * 104.8576)) / 10)} MB`
}

/** Lets the browser download the file itself (streamed to disk), without leaving the page. */
function startDownload(ticket: string, mode: BackupMode) {
  const link = document.createElement('a')
  link.href = `${ENDPOINT}/download?ticket=${encodeURIComponent(ticket)}&mode=${mode}`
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
  const [mode, setMode] = useState<BackupMode>('full')

  if (user.role !== 'admin') return <Alert variant="destructive" role="alert"><AlertDescription>{t('Hanya {admin} yang dapat membuat backup.', { admin: roleLabel('admin') })}</AlertDescription></Alert>

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setStarted(false)
    try {
      const { ticket } = await request<{ ticket: string }>(`${ENDPOINT}/ticket`, 'POST', { password })
      setPassword('')
      startDownload(ticket, mode)
      setStarted(true)
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Gagal memulai backup.'))
    } finally {
      setBusy(false)
    }
  }

  const excluded = new Set(data?.excludedRows ?? [])
  /** What the chosen mode puts in the file for a table. Schema only keeps the `_migrations` rows. */
  const rowsIncluded = (table: string) => mode === 'schema' ? table === '_migrations' : !excluded.has(table)

  return <div className="max-w-3xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{t('Backup database')}</h1>
      <p className="text-sm text-muted-foreground">{t('Unduh seluruh data sebagai satu file, untuk disimpan atau dipindahkan ke server lain.')}</p>
    </div>

    {/* Static notes, not live alerts: role="note" so screen readers do not announce them on load. */}
    <Alert role="note">
      <ShieldAlert aria-hidden />
      <AlertTitle>{t('File ini berisi data sensitif')}</AlertTitle>
      <AlertDescription>
        {/* One paragraph: AlertDescription is a grid, so loose text and <code> would stack as separate rows. */}
        <p>{t('Kata sandi semua pengguna (dalam bentuk acak) dan pengaturan rahasia ikut tersimpan. Simpan file di tempat yang aman.')}</p>
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer select-none">{t('Detail teknis')}</summary>
          <p className="mt-1">{rich('File {sql} bisa dibuka dengan {sqlite} atau DB Browser for SQLite. Hash kata sandi dan pengaturan rahasia hanya bisa dipakai bersama {pepper} dan {key} yang sama dengan server ini.', { sql: <code>.sql</code>, sqlite: <code>sqlite3</code>, pepper: <code>AUTH_PEPPER</code>, key: <code>SETTINGS_KEY</code> })}</p>
        </details>
      </AlertDescription>
    </Alert>

    <Card>
      <CardHeader>
        <CardTitle>{t('Unduh backup')}</CardTitle>
        <CardDescription>{you('Masukkan kata sandi Anda untuk memulai. Selama backup dibuat, penyimpanan data lain ditahan sebentar.', 'Masukkan kata sandimu untuk memulai. Selama backup dibuat, penyimpanan data lain ditahan sebentar.')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {loadError && <Alert variant="destructive" role="alert"><AlertDescription>{loadError.message}</AlertDescription></Alert>}
        {!data && !loadError && <Skeleton className="h-5 w-56" />}
        {/* The per-table list is for whoever needs to check it; collapsed so it does not push the form down as tables grow. */}
        {data && <details className="group rounded-md border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
            <span>{t('Isi database: {tables} tabel, {rows} baris, {size}', { tables: number.format(data.tables.length), rows: number.format(data.tables.reduce((sum, table) => sum + table.rows, 0)), size: size(data.sizeBytes) })}</span>
            <span className="ml-auto text-xs text-muted-foreground group-open:hidden">{t('Lihat rincian')}</span>
          </summary>
          <div className="border-t px-2 pb-1 sm:px-3">
            <Table>
              <TableHeader><TableRow><TableHead>{t('Tabel')}</TableHead><TableHead className="text-right">{t('Baris')}</TableHead><TableHead className="hidden sm:table-cell">{t('Di file backup')}</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.tables.map((table) => {
                  const badge = rowsIncluded(table.name) ? <Badge variant="outline">{t('Struktur + isi')}</Badge> : <Badge variant="secondary">{t('Struktur saja')}</Badge>
                  return <TableRow key={table.name}>
                    <TableCell className="align-top font-mono text-sm whitespace-normal [overflow-wrap:anywhere] sm:align-middle sm:whitespace-nowrap sm:[overflow-wrap:normal]">
                      <div>{table.name}</div>
                      <div className="mt-1 font-sans sm:hidden">{badge}</div>
                    </TableCell>
                    <TableCell className="align-top text-right tabular-nums sm:align-middle">{number.format(table.rows)}</TableCell>
                    <TableCell className="hidden sm:table-cell">{badge}</TableCell>
                  </TableRow>
                })}
              </TableBody>
            </Table>
          </div>
        </details>}
        <form onSubmit={submit}><fieldset disabled={busy} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('Isi file')}</legend>
            {([
              ['full', t('Lengkap (struktur + data)'), t('Semua tabel beserta isinya, kecuali data sementara (sesi login, percobaan login).')],
              ['schema', t('Struktur saja'), t('Tabel, index, view dan trigger tanpa isi. Hanya daftar migrasi yang ikut, agar salinannya tidak menjalankan migrasi lagi.')],
            ] as const).map(([value, title, hint]) => <label key={value} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:checked]:border-primary has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50">
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 accent-primary" aria-labelledby={`mode-${value}-title`} aria-describedby={`mode-${value}-hint`} />
              <span className="space-y-0.5">
                <span id={`mode-${value}-title`} className="block text-sm font-medium">{title}</span>
                <span id={`mode-${value}-hint`} className="block text-xs text-muted-foreground">{hint}</span>
              </span>
            </label>)}
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor="backup-password">{you('Kata sandi Anda', 'Kata sandimu')}</Label>
            <PasswordInput id="backup-password" name="password" autoComplete="current-password" required maxLength={128}
              value={password} onChange={(event) => { setPassword(event.target.value); setError('') }}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'backup-error' : undefined} />
            {error && <p id="backup-error" className="text-sm text-destructive" role="alert">{error}</p>}
          </div>
          <Button type="submit" disabled={!password}><Download />{busy ? t('Memeriksa…') : t('Unduh backup')}</Button>
          {started && <p className="text-sm text-muted-foreground" role="status">{t('Unduhan dimulai. Jika tidak mulai dalam beberapa detik, ulangi.')}</p>}
        </fieldset></form>
      </CardContent>
    </Card>

    {backupNotes(clients, data?.files ?? false).map((Note, index) => <Note key={index} />)}

    <Alert role="note">
      <Info aria-hidden />
      <AlertTitle>{t('Memulihkan production')}</AlertTitle>
      <AlertDescription>
        {t('Untuk mengembalikan database production setelah kesalahan, gunakan point-in-time recovery dari Cloudflare (hingga 30 hari ke belakang), bukan file ini.')}
      </AlertDescription>
    </Alert>
  </div>
}

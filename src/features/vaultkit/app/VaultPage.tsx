/** @jsxImportSource react */
// /app/vault: turn the signed-in account's vault on, then show how to reach it from the Bitwarden apps. The master
// password stays in this page: the browser makes the keys (app/crypto.ts) and sends only the hash and wrapped keys.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Check, Copy, LockKeyhole, Printer } from 'lucide-react'
import { APP_NAME } from '@/app.config'
import type { VaultStatus } from '@/features/vaultkit/contract'
import { date, request, type Workspace } from '@/ui/shared'
import { PageHeader } from '@/ui/page'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { PasswordInput } from '@/ui/PasswordInput'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { makeVaultKeys } from './crypto'
import { emergencySheetHtml } from './sheet'

/** Bitwarden's own minimum for a master password. */
const MASTER_MIN = 12

const serverUrl = () => window.location.origin

function printSheet(email: string) {
  const sheet = window.open('', '_blank')
  if (!sheet) return
  sheet.document.write(emergencySheetHtml(email, serverUrl(), APP_NAME))
  sheet.document.close()
  sheet.print()
}

export default function VaultPage() {
  const { user } = useOutletContext<Workspace>()
  const email = user.username
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [loadError, setLoadError] = useState('')

  const load = useCallback(async () => {
    setLoadError('')
    try { setStatus(await request<VaultStatus>('/api/vaultkit/status')) }
    catch (error) { setLoadError(error instanceof Error ? error.message : 'Gagal memuat brankas.') }
  }, [])
  useEffect(() => { void load() }, [load])

  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Brankas" description="Kata sandi Anda, dibuka di aplikasi Bitwarden dengan master password yang hanya Anda ketahui." />
    {loadError && <Alert variant="destructive" role="alert"><AlertDescription>{loadError}</AlertDescription></Alert>}
    {!status && !loadError && <Skeleton className="h-64 w-full" />}
    {status && !status.exists && <Setup email={email} onDone={load} />}
    {status?.exists && <Active status={status} />}
  </div>
}

function Setup({ email, onDone }: { email: string; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    setError('')
    if (password.length < MASTER_MIN) return setError(`Master password minimal ${MASTER_MIN} karakter.`)
    if (password !== confirm) return setError('Kedua master password tidak sama.')
    if (!understood) return setError('Centang pernyataan bahwa master password tidak bisa dipulihkan.')
    saving.current = true
    setBusy(true)
    try {
      await request('/api/vaultkit/setup', 'POST', await makeVaultKeys(password, email))
      setPassword(''); setConfirm('')
      await onDone()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Gagal mengaktifkan brankas. Coba lagi.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Aktifkan brankas</CardTitle>
      <CardDescription>Brankas dibuka dengan <strong>master password</strong>, terpisah dari kata sandi akun ini.</CardDescription>
    </CardHeader>
    <CardContent>
      <ul className="mb-6 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Master password tidak pernah dikirim ke server. Kunci brankas dibuat di browser ini.</li>
        <li>Tidak ada yang bisa memulihkannya, termasuk admin. Lupa master password berarti isi brankas hilang.</li>
        <li>Pakai kalimat panjang yang mudah Anda ingat, dan jangan sama dengan kata sandi akun.</li>
      </ul>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <div className="space-y-2">
          <Label htmlFor="master">Master password</Label>
          <NewPasswordField id="master" login={email} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="master-confirm">Ulangi master password</Label>
          <PasswordInput id="master-confirm" value={confirm} onChange={event => setConfirm(event.target.value)} autoComplete="new-password" disabled={busy} required />
        </div>
        <div className="flex items-start gap-2">
          <Checkbox id="understood" checked={understood} onCheckedChange={value => setUnderstood(value === true)} disabled={busy} />
          <Label htmlFor="understood" className="font-normal leading-snug">Saya mengerti master password tidak bisa dipulihkan oleh siapa pun.</Label>
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>{busy ? 'Membuat kunci…' : 'Aktifkan brankas'}</Button>
          <Button type="button" variant="outline" onClick={() => printSheet(email)} disabled={busy}><Printer /> Cetak lembar darurat</Button>
        </div>
      </form>
    </CardContent>
  </Card>
}

function Active({ status }: { status: Extract<VaultStatus, { exists: true }> }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(serverUrl())
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return <>
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><LockKeyhole className="size-5" /> Brankas aktif</CardTitle>
        <CardDescription>Dibuat {date.format(new Date(status.createdAt))}. Terakhir berubah {date.format(new Date(status.revisionDate))}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div><dt className="text-sm text-muted-foreground">Email</dt><dd className="break-all font-medium">{status.email}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Isi</dt><dd className="font-medium">{status.items} item, {status.folders} folder</dd></div>
        </dl>
        <div className="space-y-2">
          <Label htmlFor="server-url">Server URL</Label>
          <div className="flex gap-2">
            <input id="server-url" readOnly value={serverUrl()} className="h-9 min-w-0 flex-1 rounded-md border bg-muted px-3 font-mono text-sm" />
            <Button type="button" variant="outline" onClick={copy} aria-label="Salin server URL">{copied ? <Check /> : <Copy />} {copied ? 'Tersalin' : 'Salin'}</Button>
          </div>
        </div>
        <Button type="button" variant="outline" onClick={() => printSheet(status.email)}><Printer /> Cetak lembar darurat</Button>
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>Pasang aplikasi Bitwarden</CardTitle>
        <CardDescription>Ekstensi browser, aplikasi desktop, Android, iOS, atau <code>bw</code> CLI.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Unduh aplikasinya dari <a className="underline" href="https://bitwarden.com/download/" target="_blank" rel="noreferrer">bitwarden.com/download</a>.</li>
          <li>Di layar masuk, pilih <strong>Self-hosted</strong> (atau ikon pengaturan server), lalu isi <strong>Server URL</strong> di atas.</li>
          <li>Masuk dengan email <strong>{status.email}</strong> dan master password Anda.</li>
        </ol>
      </CardContent>
    </Card>
  </>
}

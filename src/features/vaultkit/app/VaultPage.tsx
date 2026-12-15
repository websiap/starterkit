/** @jsxImportSource react */
// /app, the app's home: a checklist for a new owner, turning the signed-in account's vault on, then show how to reach it from the Bitwarden apps. The master
// password stays in this page: the browser makes the keys (app/crypto.ts) and sends only the hash and wrapped keys.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Check, Copy, LockKeyhole, Printer, RefreshCw } from 'lucide-react'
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
  const [sheetSaved, markSheetSaved] = useSheetSaved(email)

  const load = useCallback(async () => {
    setLoadError('')
    try { setStatus(await request<VaultStatus>('/api/vaultkit/status')) }
    catch (error) { setLoadError(error instanceof Error ? error.message : 'Gagal memuat brankas.') }
  }, [])
  useEffect(() => { void load() }, [load])

  const print = () => { printSheet(email); markSheetSaved() }
  const steps: Step[] = [
    { label: 'Aktifkan brankas', hint: 'Buat master password di halaman ini.', done: !!status?.exists },
    { label: 'Simpan lembar darurat', hint: 'Cetak, tulis master password di sana, simpan di tempat aman.', done: sheetSaved, action: { label: 'Cetak', run: print } },
    { label: 'Hubungkan aplikasi Bitwarden', hint: 'Masuk dari ekstensi browser, ponsel, atau desktop.', done: !!status?.exists && status.apps > 0 },
  ]

  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Brankas" description="Kata sandi Anda, dibuka di aplikasi Bitwarden dengan master password yang hanya Anda ketahui." />
    {loadError && <Alert variant="destructive" role="alert"><AlertDescription>{loadError}</AlertDescription></Alert>}
    {!status && !loadError && <Skeleton className="h-64 w-full" />}
    {status && steps.some(step => !step.done) && <Checklist steps={steps} />}
    {status && !status.exists && <Setup email={email} onDone={load} onPrint={print} />}
    {status?.exists && <Active status={status} onPrint={print} onRefresh={load} />}
  </div>
}

/** Whether the emergency sheet was printed from this browser. Only a reminder: nothing on the server depends on it. */
function useSheetSaved(email: string): [boolean, () => void] {
  const key = `vaultkit:sheet:${email}`
  const [saved, setSaved] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  return [saved, () => { try { localStorage.setItem(key, '1') } catch { /* private mode */ } setSaved(true) }]
}

type Step = { label: string; hint: string; done: boolean; action?: { label: string; run: () => void } }

function Checklist({ steps }: { steps: Step[] }) {
  const done = steps.filter(step => step.done).length
  return <Card>
    <CardHeader>
      <CardTitle>Mulai pakai {APP_NAME}</CardTitle>
      <CardDescription>{done} dari {steps.length} langkah selesai.</CardDescription>
    </CardHeader>
    <CardContent>
      <ol className="space-y-3">
        {steps.map((step, index) => <li key={step.label} className="flex items-start gap-3">
          <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium ${step.done ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground'}`} aria-hidden>
            {step.done ? <Check className="size-3.5" /> : index + 1}
          </span>
          <div className="flex-1 text-sm">
            <p className={step.done ? 'text-muted-foreground line-through' : 'font-medium'}>{step.label}<span className="sr-only">{step.done ? ' (selesai)' : ' (belum)'}</span></p>
            {!step.done && <p className="text-muted-foreground">{step.hint}</p>}
          </div>
          {!step.done && step.action && <Button type="button" variant="outline" size="sm" onClick={step.action.run}><Printer /> {step.action.label}</Button>}
        </li>)}
      </ol>
    </CardContent>
  </Card>
}

function Setup({ email, onDone, onPrint }: { email: string; onDone: () => Promise<void>; onPrint: () => void }) {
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
          <Button type="button" variant="outline" onClick={onPrint} disabled={busy}><Printer /> Cetak lembar darurat</Button>
        </div>
      </form>
    </CardContent>
  </Card>
}

function Active({ status, onPrint, onRefresh }: { status: Extract<VaultStatus, { exists: true }>; onPrint: () => void; onRefresh: () => Promise<void> }) {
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
        <CardDescription><span className="break-all">{status.email}</span> · dibuat {date.format(new Date(status.createdAt))}, terakhir berubah {date.format(new Date(status.revisionDate))}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-3 gap-4">
          <div><dt className="text-sm text-muted-foreground">Item</dt><dd className="text-2xl font-semibold tabular-nums">{status.items}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Folder</dt><dd className="text-2xl font-semibold tabular-nums">{status.folders}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Aplikasi masuk</dt><dd className="text-2xl font-semibold tabular-nums">{status.apps}</dd></div>
        </dl>
        <p className="text-xs text-muted-foreground">Isi brankas terenkripsi: nama dan kata sandinya hanya terbaca di aplikasi Bitwarden.</p>
        <Button type="button" variant="outline" onClick={onPrint}><Printer /> Cetak lembar darurat</Button>
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>Hubungkan aplikasi Bitwarden</CardTitle>
        <CardDescription>Ekstensi browser, aplikasi desktop, Android, iOS, atau <code>bw</code> CLI.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="server-url">Server URL</Label>
          <div className="flex gap-2">
            <input id="server-url" readOnly value={serverUrl()} onFocus={event => event.currentTarget.select()} className="h-9 min-w-0 flex-1 rounded-md border bg-muted px-3 font-mono text-sm" />
            <Button type="button" variant="outline" onClick={copy} aria-label="Salin server URL">{copied ? <Check /> : <Copy />} {copied ? 'Tersalin' : 'Salin'}</Button>
          </div>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Unduh aplikasinya dari <a className="underline" href="https://bitwarden.com/download/" target="_blank" rel="noreferrer">bitwarden.com/download</a>.</li>
          <li>Di layar masuk, pilih <strong>Self-hosted</strong> (atau ikon pengaturan server), lalu tempel <strong>Server URL</strong> di atas.</li>
          <li>Masuk dengan email <strong className="break-all">{status.email}</strong> dan master password Anda.</li>
        </ol>
        {status.apps === 0 && <Button type="button" variant="ghost" size="sm" onClick={() => void onRefresh()}><RefreshCw /> Sudah masuk? Periksa lagi</Button>}
      </CardContent>
    </Card>
  </>
}

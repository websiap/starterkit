/** @jsxImportSource react */
// /app, the app's home: turning the signed-in account's vault on, then the vault itself behind its master password. The
// master password stays in this page: the browser makes the keys (app/crypto.ts) and sends only the hash and wrapped keys.
import { useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Check, Printer, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { APP_NAME } from '@/app.config'
import { request, type Workspace } from '@/ui/shared'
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
import { unlock, useVault } from './session'
import { useSheet, useStatus } from './status'
import { Unlock } from './Unlock'
import { VaultContent } from './VaultContent'

/** Bitwarden's own minimum for a master password. */
const MASTER_MIN = 12

export default function VaultPage() {
  const { user } = useOutletContext<Workspace>()
  const email = user.username
  const { status, error, load } = useStatus()
  const { vault } = useVault()
  const sheet = useSheet(email)
  const steps: Step[] = [
    { label: 'Aktifkan brankas', hint: 'Buat master password di halaman ini.', done: !!status?.exists },
    { label: 'Simpan lembar darurat', hint: 'Cetak, tulis master password di sana, simpan di tempat aman.', done: sheet.printed, action: { label: 'Cetak', run: sheet.print } },
  ]
  const checklist = status && steps.some(step => !step.done) && <Checklist steps={steps} />

  /** Opens the new vault with the password just made, so it is not asked twice. */
  async function onSetup(password: string) {
    const next = await load()
    if (next?.exists) await unlock(password, next).catch(() => toast.success('Brankas aktif. Buka dengan master password Anda.'))
    window.scrollTo(0, 0) // the form that was filled in stood lower on the page
  }

  return <div className="max-w-4xl space-y-6">
    <PageHeader title="Brankas" description={vault ? undefined : 'Kata sandi dan data rahasia Anda, dibuka dengan master password yang hanya Anda ketahui.'} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription className="space-y-2"><p>{error}</p><Button type="button" variant="outline" size="sm" onClick={() => void load()}><RefreshCw /> Coba lagi</Button></AlertDescription></Alert>}
    {!status && !error && <Skeleton className="h-64 w-full max-w-2xl" />}
    {status && !status.exists && <div className="max-w-2xl space-y-6">{checklist}<Setup email={email} onDone={onSetup} onPrint={sheet.print} /></div>}
    {status?.exists && <>
      {status.disabled ? <Alert variant="destructive" role="alert"><AlertDescription>Brankas ini dinonaktifkan. Hubungi admin untuk mengaktifkannya lagi.</AlertDescription></Alert>
        : vault ? <VaultContent vault={vault} status={status} />
          : <Unlock status={status} />}
      {checklist && <div className="max-w-2xl">{checklist}</div>}
    </>}
  </div>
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

function Setup({ email, onDone, onPrint }: { email: string; onDone: (password: string) => Promise<void>; onPrint: () => void }) {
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
      await onDone(password)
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

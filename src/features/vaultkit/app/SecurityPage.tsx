/** @jsxImportSource react */
// /app/security: change the master password. Both passwords stay in this page; the server gets hashes and the wrapped key.
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { CircleCheck, Printer } from 'lucide-react'
import { useUnsaved, type Workspace } from '@/ui/shared'
import { PageHeader } from '@/ui/page'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { PasswordInput } from '@/ui/PasswordInput'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { MASTER_MIN } from './crypto'
import { Gate, message, StepTitle } from './Gate'
import { changeMasterPassword } from './session'
import { useSheet } from './status'

export default function SecurityPage() {
  const { user } = useOutletContext<Workspace>()
  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Keamanan" description="Ganti master password yang membuka brankas ini." />
    <Gate>{() => <Security email={user.username} />}</Gate>
  </div>
}

function Security({ email }: { email: string }) {
  const [result, setResult] = useState<'changed' | 'unsure' | null>(null)
  const sheet = useSheet(email)
  if (result === 'unsure') return <Card>
    <CardHeader><StepTitle>Belum pasti apakah master password berganti</StepTitle><CardDescription>Koneksi terputus sebelum server menjawab.</CardDescription></CardHeader>
    <CardContent className="space-y-3 text-sm">
      <p><strong>Simpan kedua master password dulu,</strong> yang lama dan yang baru. Salah satunya berlaku, dan isi brankas tetap utuh.</p>
      <p>Setelah internet tersambung, kunci brankas lalu buka dengan yang baru. Kalau ditolak, yang lama masih berlaku.</p>
    </CardContent>
  </Card>
  if (result === 'changed') return <Card>
    <CardHeader><StepTitle><span className="flex items-center gap-2"><CircleCheck className="size-5 text-success" aria-hidden /> Master password sudah diganti</span></StepTitle><CardDescription>Mulai sekarang brankas hanya terbuka dengan yang baru.</CardDescription></CardHeader>
    <CardContent className="space-y-4 text-sm">
      <ol className="list-decimal space-y-2 pl-5">
        <li><strong>Cetak lembar darurat baru,</strong> tulis master password baru di sana, lalu hancurkan lembar yang lama.</li>
        <li>Semua aplikasi Bitwarden sudah dikeluarkan. Masuk lagi di tiap perangkat dengan master password baru.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={sheet.print}><Printer /> Cetak lembar darurat</Button>
        <Button asChild variant="outline"><Link to="/app">Kembali ke brankas</Link></Button>
      </div>
    </CardContent>
  </Card>
  return <ChangePassword email={email} onDone={result => { if (result === 'changed') sheet.reset(); setResult(result) }} />
}

function ChangePassword({ email, onDone }: { email: string; onDone: (result: 'changed' | 'unsure') => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useUnsaved(false, busy)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (!current) return setError('Isi master password sekarang.')
    if (next.length < MASTER_MIN) return setError(`Master password baru minimal ${MASTER_MIN} karakter.`)
    if (next !== confirm) return setError('Kedua master password baru tidak sama.')
    if (next === current) return setError('Master password baru harus berbeda dari yang sekarang.')
    setBusy(true)
    try { onDone(await changeMasterPassword(current, next)) } catch (problem) {
      setError(message(problem))
      setBusy(false)
    }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Ganti master password</CardTitle>
      <CardDescription>Isi brankas tidak berubah. Kunci dibuat ulang di browser ini, dan master password tidak dikirim ke server.</CardDescription>
    </CardHeader>
    <CardContent>
      <ul className="mb-6 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Semua aplikasi Bitwarden akan dikeluarkan dan harus masuk lagi.</li>
        <li>Lembar darurat yang lama tidak berlaku lagi. Siapkan yang baru.</li>
        <li>Tidak ada yang bisa memulihkan master password baru kalau Anda lupa.</li>
      </ul>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <div className="space-y-2">
          <Label htmlFor="current">Master password sekarang</Label>
          <PasswordInput id="current" value={current} onChange={event => setCurrent(event.target.value)} autoComplete="off" disabled={busy} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="next">Master password baru</Label>
          <NewPasswordField id="next" login={email} value={next} onChange={event => setNext(event.target.value)} disabled={busy} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="next-confirm">Ulangi master password baru</Label>
          <PasswordInput id="next-confirm" value={confirm} onChange={event => setConfirm(event.target.value)} autoComplete="new-password" disabled={busy} />
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button type="submit" disabled={busy}>{busy ? 'Mengganti…' : 'Ganti master password'}</Button>
      </form>
    </CardContent>
  </Card>
}

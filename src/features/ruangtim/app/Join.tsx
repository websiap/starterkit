/** @jsxImportSource react */
// /gabung/<token>: who invited me to which company, then my name and a password. After joining, sign in and open the
// invitation's first room, where the welcome card waits.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { request, RequestError } from '@/ui/shared'
import { PASSWORD_MIN } from '@/app.config'
import { ROLE_LABELS } from '../access'
import { LIMITS, type InvitationPreview } from '../contract'

const token = window.location.pathname.split('/').pop() ?? ''

function Closed({ title, text }: { title: string; text: string }) {
  return <div className="space-y-4">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    <p className="text-muted-foreground">{text}</p>
    <Button asChild variant="outline"><a href="/login">Masuk</a></Button>
  </div>
}

export default function Join() {
  const [preview, setPreview] = useState<InvitationPreview | null | undefined>(undefined)
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [joined, setJoined] = useState<{ email: string; roomId: number } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    request<InvitationPreview>(`/api/ruangtim/gabung/${token}`)
      .then(found => { setPreview(found); setFullName(found.fullName) }, () => setPreview(null))
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    const password = new FormData(event.currentTarget).get('password')
    setBusy(true); setError('')
    try {
      const account = joined ?? await request<{ email: string; roomId: number }>(`/api/ruangtim/gabung/${token}`, 'POST', { fullName, password })
      setJoined(account)
      await request('/api/auth/login', 'POST', { username: account.email, password })
      window.location.assign(`/app/ruang/${account.roomId}`)
    } catch (failure) {
      setError(failure instanceof RequestError || failure instanceof Error ? failure.message : 'Tidak dapat terhubung.')
      pending.current = false
      setBusy(false)
    }
  }

  return <main className="mx-auto max-w-md px-6 py-16">{
    preview === undefined ? <p className="text-muted-foreground" aria-busy="true">Memuat undangan…</p>
    : preview === null ? <Closed title="Tautan tidak dikenal" text="Tautan undangan ini tidak ditemukan. Periksa kembali tautannya, atau minta orang yang mengundang untuk mengirim ulang." />
    : preview.status === 'accepted' || preview.hasAccount ? <Closed title="Kamu sudah bergabung" text={`Akun untuk ${preview.email} sudah ada di ${preview.company}. Masuk dengan email dan kata sandimu.`} />
    : preview.status !== 'pending' ? <Closed title={preview.status === 'expired' ? 'Tautan sudah kedaluwarsa' : 'Undangan sudah dicabut'} text={`Minta ${preview.invitedBy} mengirim ulang undangan ke ${preview.company}.`} />
    : <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{preview.invitedBy} mengundangmu ke</p>
        <h1 className="text-3xl font-semibold tracking-tight">{preview.company}</h1>
        <div className="flex flex-wrap gap-1.5"><Badge>{ROLE_LABELS[preview.role]}</Badge>{preview.rooms.map(room => <Badge key={room} variant="secondary">{room}</Badge>)}</div>
      </div>
      <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-5">
        <div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" value={preview.email} readOnly className="bg-muted" /></div>
        <div className="space-y-2"><Label htmlFor="full-name">Nama lengkap</Label><Input id="full-name" value={fullName} onChange={event => setFullName(event.target.value)} required maxLength={LIMITS.fullName} autoComplete="name" autoFocus={!preview.fullName} /></div>
        <div className="space-y-2"><Label htmlFor="password">Buat kata sandi</Label><PasswordInput id="password" name="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} aria-describedby="password-help" autoFocus={!!preview.fullName} /><p id="password-help" className="text-xs text-muted-foreground">{PASSWORD_MIN}–128 karakter.</p></div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        {joined && <p className="text-sm text-muted-foreground" role="status">Akunmu sudah dibuat. Jika belum masuk, coba lagi dengan kata sandi yang sama atau buka halaman Masuk.</p>}
        <Button type="submit">{busy ? joined ? 'Masuk…' : 'Bergabung…' : joined ? 'Coba masuk lagi' : `Gabung ke ${preview.company}`}</Button>
      </fieldset></form>
      <p className="text-sm text-muted-foreground">Sudah punya akun? <a className="underline" href="/login">Masuk</a></p>
    </div>
  }</main>
}

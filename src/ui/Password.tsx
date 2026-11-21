/** @jsxImportSource react */
import { useRef, useState, type FormEvent } from 'react'
import { PASSWORD_MIN } from '@/app.config'
import { request } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { PasswordInput } from '@/ui/PasswordInput'

export function PasswordForm({ forced = false, onBusyChange }: { forced?: boolean; onBusyChange?: (busy: boolean) => void }) {
  const saving = useRef(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [next, setNext] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [confirmTouched, setConfirmTouched] = useState(false)
  // Say it as soon as it is known: once the confirmation has been left, or once it is as long as the new password.
  const mismatch = confirmation !== '' && confirmation !== next && (confirmTouched || confirmation.length >= next.length)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    if (next !== confirmation) { setConfirmTouched(true); return }
    const form = new FormData(event.currentTarget)
    saving.current = true
    onBusyChange?.(true)
    setBusy(true); setError('')
    try {
      await request('/api/auth/password', 'POST', { currentPassword: form.get('currentPassword'), newPassword: next })
      window.location.assign('/login')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Gagal mengganti kata sandi.')
      saving.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }
  return <form onSubmit={save} aria-busy={busy}><fieldset disabled={busy} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="current-password">{forced ? 'Kata sandi sementara' : 'Kata sandi saat ini'}</Label>
            <PasswordInput id="current-password" name="currentPassword" autoComplete="current-password" required maxLength={128} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">Kata sandi baru</Label>
            <PasswordInput id="new-password" name="newPassword" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} aria-describedby="password-help"
              value={next} onChange={(event) => setNext(event.target.value)} />
            <p id="password-help" className="text-xs text-muted-foreground">Gunakan {PASSWORD_MIN}–128 karakter.{next.length > 0 && next.length < PASSWORD_MIN && ` Kurang ${PASSWORD_MIN - next.length} karakter lagi.`}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmation">Ulangi kata sandi baru</Label>
            <PasswordInput id="confirmation" name="confirmation" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128}
              value={confirmation} onChange={(event) => setConfirmation(event.target.value)} onBlur={() => setConfirmTouched(true)}
              aria-invalid={mismatch || undefined} aria-describedby={mismatch ? 'confirmation-error' : undefined} />
            {mismatch && <p id="confirmation-error" className="text-sm text-destructive" role="alert">Kata sandi tidak sama dengan kata sandi baru.</p>}
          </div>
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          <Button type="submit" className="w-full sm:w-auto">{busy ? 'Menyimpan…' : 'Simpan kata sandi baru'}</Button>
  </fieldset></form>
}

/** `forced`: the account still has a temporary password from an admin, and must change it before anything else. */
export default function Password({ forced = false }: { forced?: boolean }) {
  return <div className="mx-auto max-w-xl space-y-6">
    <div>
      <h1 className="text-3xl font-semibold">{forced ? 'Buat kata sandi baru' : 'Ganti kata sandi'}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{forced
        ? 'Akun Anda masih memakai kata sandi sementara dari admin. Ganti dulu sebelum melanjutkan. Setelah berhasil, masuk kembali dengan kata sandi baru.'
        : 'Setelah berhasil, masuk kembali dengan kata sandi baru.'}</p>
    </div>
    <Card>
      <CardHeader><CardTitle>Kata sandi akun</CardTitle></CardHeader>
      <CardContent><PasswordForm forced={forced} /></CardContent>
    </Card>
  </div>
}

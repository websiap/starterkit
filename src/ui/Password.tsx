/** @jsxImportSource react */
import { useRef, useState, type FormEvent } from 'react'
import { PASSWORD_MIN, pinOf, roleLabel, secretLabel, secretWord, you } from '@/app.config'
import type { AuthRole } from '@/features/auth/contract'
import { request } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { PasswordInput } from '@/ui/PasswordInput'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { t } from '@/locale'

/** `login`: the account's login name, which the new password should not contain. `role`: whether it has a password or a PIN. */
export function PasswordForm({ forced = false, login, role, onBusyChange }: { forced?: boolean; login?: string; role?: AuthRole; onBusyChange?: (busy: boolean) => void }) {
  const saving = useRef(false)
  const pin = pinOf(role)
  const [word, label] = [secretWord(role), secretLabel(role)]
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
      setError(error instanceof Error ? error.message : t('Gagal mengganti {word}.', { word }))
      saving.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }
  return <form onSubmit={save} aria-busy={busy}><fieldset disabled={busy} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="current-password">{forced ? t('{label} sementara', { label }) : t('{label} saat ini', { label })}</Label>
            <PasswordInput pin={pin} id="current-password" name="currentPassword" autoComplete="current-password" required maxLength={128} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">{t('{label} baru', { label })}</Label>
            <NewPasswordField pin={pin} id="new-password" name="newPassword" required login={login} value={next} onChange={(event) => setNext(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmation">{t('Ulangi {word} baru', { word })}</Label>
            <PasswordInput pin={pin} id="confirmation" name="confirmation" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128}
              value={confirmation} onChange={(event) => setConfirmation(event.target.value)} onBlur={() => setConfirmTouched(true)}
              aria-invalid={mismatch || undefined} aria-describedby={mismatch ? 'confirmation-error' : undefined} />
            {mismatch && <p id="confirmation-error" className="text-sm text-destructive" role="alert">{t('{label} tidak sama dengan {word} baru.', { label, word })}</p>}
          </div>
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          <Button type="submit" className="w-full sm:w-auto">{busy ? t('Menyimpan…') : t('Simpan {word} baru', { word })}</Button>
  </fieldset></form>
}

/** `forced`: the account still has a temporary password from an admin, and must change it before anything else. */
export default function Password({ forced = false, login, role }: { forced?: boolean; login?: string; role?: AuthRole }) {
  const word = secretWord(role)
  return <div className="mx-auto max-w-xl space-y-6">
    <div>
      <h1 className="text-3xl font-semibold">{forced ? t('Buat {word} baru', { word }) : t('Ganti {word}', { word })}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{forced
        ? you('Akun Anda masih memakai {word} sementara dari {admin}. Ganti dulu sebelum melanjutkan. Setelah berhasil, masuk kembali dengan {word} baru.', 'Akunmu masih memakai {word} sementara dari {admin}. Ganti dulu sebelum melanjutkan. Setelah berhasil, masuk kembali dengan {word} baru.', { word, admin: roleLabel('admin') })
        : t('Setelah berhasil, masuk kembali dengan {word} baru.', { word })}</p>
    </div>
    <Card>
      <CardHeader><CardTitle>{t('{label} akun', { label: secretLabel(role) })}</CardTitle></CardHeader>
      <CardContent><PasswordForm forced={forced} login={login} role={role} /></CardContent>
    </Card>
  </div>
}

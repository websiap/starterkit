/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { request } from '@/ui/shared'

/** The owner sets their password through the activation or reset link, then signs in. */
export default function Activate() {
  const token = new URLSearchParams(window.location.search).get('token') ?? ''
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await request('/api/auth/activate', 'POST', {
        token,
        password: data.get('password'),
      })
      window.location.assign('/login?activated=1')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Link aktivasi tidak valid atau telah kedaluwarsa.')
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-md space-y-6 px-6 py-20">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">Atur kata sandi</h1>
        <p className="text-muted-foreground">Link ini hanya dapat digunakan sekali dan berlaku 24 jam.</p>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="grid gap-5">
          <div className="space-y-2">
            <Label htmlFor="password">Kata sandi baru</Label>
            <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={8} maxLength={128} autoFocus />
            <p className="text-xs text-muted-foreground">8–128 karakter.</p>
          </div>
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          <Button type="submit">{busy ? 'Menyimpan…' : 'Simpan kata sandi'}</Button>
        </fieldset>
      </form>
    </main>
  )
}

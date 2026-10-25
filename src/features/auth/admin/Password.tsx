/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { request } from '@/admin/shared'
import { Button } from '@/admin/components/ui/button'
import { Input } from '@/admin/components/ui/input'
import { Label } from '@/admin/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/components/ui/card'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'

export default function Password() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const newPassword = String(form.get('newPassword'))
    if (newPassword !== form.get('confirmation')) { setError('Konfirmasi kata sandi tidak cocok.'); return }
    setBusy(true); setError('')
    try {
      await request('/api/auth/password', 'POST', { currentPassword: form.get('currentPassword'), newPassword })
      window.location.assign('/admin/login')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal mengganti kata sandi.'); setBusy(false) }
  }
  return <div className="mx-auto max-w-xl space-y-6"><div><h1 className="text-3xl font-semibold">Ganti kata sandi.</h1><p className="mt-2 text-sm text-muted-foreground">Kata sandi sementara wajib diganti sebelum mengakses konten. Setelah berhasil, masuk kembali dengan kata sandi baru.</p></div>{error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}<Card><CardHeader><CardTitle>Kata sandi akun</CardTitle></CardHeader><CardContent><form onSubmit={save} className="space-y-5"><fieldset disabled={busy} className="space-y-5"><div className="space-y-2"><Label htmlFor="current-password">Kata sandi saat ini</Label><Input id="current-password" name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></div><div className="space-y-2"><Label htmlFor="new-password">Kata sandi baru</Label><Input id="new-password" name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby="password-help" /><p id="password-help" className="text-xs text-muted-foreground">Gunakan 12–128 karakter.</p></div><div className="space-y-2"><Label htmlFor="confirmation">Ulangi kata sandi baru</Label><Input id="confirmation" name="confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></div><Button type="submit">{busy ? 'Menyimpan…' : 'Ganti kata sandi'}</Button></fieldset></form></CardContent></Card></div>
}

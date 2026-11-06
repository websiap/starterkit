/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import '@/admin/style.css'
import { APP_NAME } from '@/app.config'

function AuthForm() {
  const register = location.pathname === '/admin/register'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const response = await fetch(`/api/auth/${register ? 'register' : 'login'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: data.get('username'), password: data.get('password') }) })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Tidak dapat masuk.')
      location.assign('/admin')
    } catch (error) { setError(error instanceof Error ? error.message : 'Tidak dapat terhubung.') }
    finally { setBusy(false) }
  }
  return <main className="mx-auto max-w-md px-6 py-20"><h1 className="text-3xl font-bold">{register ? 'Buat admin pertama' : `Masuk ke ${APP_NAME}`}</h1><p className="my-5 text-muted-foreground">{register ? 'Pendaftaran ditutup setelah admin pertama dibuat.' : 'Gunakan username dan password akun Anda.'}</p><form onSubmit={submit} className="grid gap-4"><label>Username<input className="mt-2 block w-full rounded border p-3" name="username" autoComplete="username" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]+" /></label><label>Password<input className="mt-2 block w-full rounded border p-3" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : 1} maxLength={128} /></label>{register && <p className="text-sm">Password minimal 12 karakter. Simpan dengan aman; pemulihan melalui pemilik akses Cloudflare.</p>}{error && <p role="alert" className="text-destructive">{error}</p>}<button className="rounded bg-primary p-3 text-primary-foreground disabled:opacity-50" disabled={busy}>{busy ? 'Memproses…' : register ? 'Daftar sebagai admin' : 'Masuk'}</button></form><a href="/" className="mt-6 inline-block underline">Kembali ke situs</a></main>
}
createRoot(document.getElementById('auth-root')!).render(<AuthForm />)

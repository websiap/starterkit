/** @jsxImportSource react */
// The signup form at /daftar: name, WhatsApp number (the login), optional email, password, and the consent the
// organization asks for. A new account is signed in at once and lands on its home.
import { useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { ThemeMenu } from '@/ui/ThemeMenu'
import { request } from '@/ui/shared'
import { getPublicSettings } from '@/ui/site'
import { siteTitle } from '@/features/site/title'
import { PASSWORD_MIN } from '@/app.config'

function SignupPage() {
  const settings = getPublicSettings()
  const open = settings['donations.signupOpen'] === true
  const consent = String(settings['donations.signupConsent'] ?? '').trim()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [agreed, setAgreed] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await request('/api/akun/daftar', 'POST', { name: data.get('name'), whatsapp: data.get('whatsapp'), email: data.get('email'), password: data.get('password'), consent: agreed })
      window.location.assign('/app')
    } catch (error) { setError(error instanceof Error ? error.message : 'Tidak dapat terhubung.'); setBusy(false) }
  }

  return <main className="mx-auto max-w-md space-y-6 px-6 py-20">
    <div className="space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight">Daftar di {siteTitle(settings)}</h1>
      <p className="text-muted-foreground">Dengan akun, riwayat donasi dan penggalangan Anda tersimpan di satu tempat.</p>
    </div>
    {!open ? <Alert role="status"><AlertDescription>Pendaftaran akun sedang ditutup. Anda tetap bisa berdonasi tanpa akun.</AlertDescription></Alert>
      : <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-5">
        <div className="space-y-2"><Label htmlFor="name">Nama</Label><Input id="name" name="name" autoComplete="name" required maxLength={120} /></div>
        <div className="space-y-2"><Label htmlFor="whatsapp">Nomor WhatsApp</Label>
          <Input id="whatsapp" name="whatsapp" inputMode="tel" autoComplete="tel" required maxLength={30} placeholder="0812 3456 7890" aria-describedby="whatsapp-help" />
          <p id="whatsapp-help" className="text-xs text-muted-foreground">Dipakai untuk masuk dan dihubungi CS. Boleh diawali 0, 62, atau +62.</p></div>
        <div className="space-y-2"><Label htmlFor="email">Email <span className="font-normal text-muted-foreground">(opsional)</span></Label><Input id="email" name="email" type="email" autoComplete="email" maxLength={254} /></div>
        <div className="space-y-2"><Label htmlFor="password">Kata sandi</Label><PasswordInput id="password" name="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} aria-describedby="password-help" />
          <p id="password-help" className="text-xs text-muted-foreground">{PASSWORD_MIN}–128 karakter.</p></div>
        {consent && <div className="flex items-start gap-3"><Checkbox id="consent" checked={agreed} onCheckedChange={value => setAgreed(value === true)} required /><Label htmlFor="consent" className="font-normal leading-snug whitespace-pre-line">{consent}</Label></div>}
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button type="submit" disabled={busy || (!!consent && !agreed)}>{busy ? 'Memproses…' : 'Daftar'}</Button>
      </fieldset></form>}
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <a className="underline" href="/login">Sudah punya akun? Masuk</a>
      <a className="underline" href="/">Kembali ke situs</a>
    </div>
  </main>
}

createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <SignupPage />
</>)

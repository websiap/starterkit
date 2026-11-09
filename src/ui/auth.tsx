/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import Password from '@/ui/Password'
import { ThemeMenu } from '@/ui/ThemeMenu'
import { request } from '@/ui/shared'
import { siteTitle } from '@/features/site/title'
import { getPublicSettings } from '@/ui/site'

/** Only follow `?next=` into the SPAs, never to another origin. */
function nextPath(fallback: string) {
  const next = new URLSearchParams(window.location.search).get('next')
  return next && /^\/(app|admin)(\/|$)/.test(next) ? next : fallback
}

const screens = {
  '/login': { title: `Masuk ke ${siteTitle(getPublicSettings())}`, intro: 'Gunakan username dan password akun Anda.', action: 'login', submit: 'Masuk', target: () => nextPath('/app') },
  '/setup': { title: 'Buat admin pertama', intro: 'Akun pertama menjadi admin. Selesaikan sebelum membagikan URL situs.', action: 'register', submit: 'Daftar sebagai admin', target: () => '/admin' },
  '/signup': { title: `Daftar di ${siteTitle(getPublicSettings())}`, intro: 'Buat akun member baru.', action: 'register', submit: 'Daftar', target: () => '/app' },
} as const

function CredentialsForm({ screen }: { screen: (typeof screens)[keyof typeof screens] }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const creating = screen.action === 'register'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await request(`/api/auth/${screen.action}`, 'POST', { username: data.get('username'), password: data.get('password') })
      window.location.assign(screen.target())
    } catch (error) { setError(error instanceof Error ? error.message : 'Tidak dapat terhubung.'); setBusy(false) }
  }
  return <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-5">
    <div className="space-y-2"><Label htmlFor="username">Username</Label><Input id="username" name="username" autoComplete="username" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_\-]+" /></div>
    <div className="space-y-2"><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? 12 : 1} maxLength={128} aria-describedby={creating ? 'password-help' : undefined} />{creating && <p id="password-help" className="text-xs text-muted-foreground">12–128 karakter.</p>}</div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <Button type="submit">{busy ? 'Memproses…' : screen.submit}</Button>
  </fieldset></form>
}

function AuthPage() {
  const path = window.location.pathname
  if (path === '/password') return <main className="px-5 py-16"><Password /><p className="mt-6 text-center text-sm"><a className="underline" href="/app">Batal</a></p></main>
  const screen = screens[path as keyof typeof screens] ?? screens['/login']
  return <main className="mx-auto max-w-md space-y-6 px-6 py-20">
    <div className="space-y-3"><h1 className="text-3xl font-semibold tracking-tight">{screen.title}</h1><p className="text-muted-foreground">{screen.intro}</p></div>
    <CredentialsForm screen={screen} />
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {path === '/login' && getPublicSettings()['auth.publicSignup'] && <a className="underline" href="/signup">Buat akun</a>}
      {path === '/signup' && <a className="underline" href="/login">Sudah punya akun? Masuk</a>}
      <a className="underline" href="/">Kembali ke situs</a>
    </div>
  </main>
}

createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <AuthPage />
</>)

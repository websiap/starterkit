/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import Password from '@/ui/Password'
import { PasswordInput } from '@/ui/PasswordInput'
import { ThemeMenu } from '@/ui/ThemeMenu'
import { request } from '@/ui/shared'
import { siteTitle } from '@/features/site/title'
import { getPublicSettings } from '@/ui/site'
import type { AuthUser } from '@/features/auth/contract'
import { ADMIN_HOME, LOGIN, PASSWORD_MIN } from '@/app.config'

/**
 * Only follow `?next=` to a path on this site (a public page may send a visitor to log in and come back), never to
 * another origin. Without it, `/login`: the server sends a signed-in user to their home (`/app`, or what the filter
 * `auth.homeAfterLogin` returns).
 */
function nextPath(fallback: string) {
  const next = new URLSearchParams(window.location.search).get('next')
  return next && /^\/(?![/\\])[^\\\s]*$/.test(next) ? next : fallback
}

const BY_EMAIL = LOGIN === 'email'
const NAME_LABEL = BY_EMAIL ? 'Email' : 'Nama pengguna'

const screens = {
  '/login': { title: `Masuk ke ${siteTitle(getPublicSettings())}`, intro: `Gunakan ${NAME_LABEL.toLowerCase()} dan kata sandi akun Anda.`, action: 'login', submit: 'Masuk', target: () => nextPath('/login') },
  '/setup': { title: 'Buat admin pertama', intro: 'Akun pertama menjadi admin. Selesaikan sebelum membagikan URL situs.', action: 'register', submit: 'Daftar sebagai admin', target: () => ADMIN_HOME },
  '/signup': { title: `Daftar di ${siteTitle(getPublicSettings())}`, intro: 'Buat akun member baru.', action: 'register', submit: 'Daftar', target: () => '/login' },
} as const

/**
 * The web installer opens `/setup#setup=<code>` when the Worker has a `SETUP_CODE` secret. The code is taken out of
 * the address bar at once; the field shows only when the server asks for a code (`setupCode` in /api/auth/me).
 */
const codeFromInstaller = (() => {
  const code = new URLSearchParams(window.location.hash.slice(1)).get('setup') ?? ''
  if (code) history.replaceState(null, '', window.location.pathname + window.location.search)
  return code
})()

function useSetupCodeRequired(active: boolean) {
  const [required, setRequired] = useState(false)
  useEffect(() => {
    if (!active) return
    request<{ setupCode?: true }>('/api/auth/me').then((me) => setRequired(me.setupCode === true), () => {})
  }, [active])
  return required
}

function CredentialsForm({ screen }: { screen: (typeof screens)[keyof typeof screens] }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const creating = screen.action === 'register'
  const askCode = useSetupCodeRequired(screen === screens['/setup'])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await request(`/api/auth/${screen.action}`, 'POST', { username: data.get('username'), password: data.get('password'), ...(askCode ? { setupCode: data.get('setupCode') } : {}) })
      window.location.assign(screen.target())
    } catch (error) { setError(error instanceof Error ? error.message : 'Tidak dapat terhubung.'); setBusy(false) }
  }
  return <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-5">
    <div className="space-y-2"><Label htmlFor="username">{NAME_LABEL}</Label>{BY_EMAIL
      ? <Input id="username" name="username" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={254} />
      : <Input id="username" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required minLength={3} maxLength={40} pattern="[A-Za-z0-9_\-]+" />}</div>
    <div className="space-y-2"><Label htmlFor="password">Kata sandi</Label><PasswordInput id="password" name="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? PASSWORD_MIN : 1} maxLength={128} aria-describedby={creating ? 'password-help' : undefined} />{creating && <p id="password-help" className="text-xs text-muted-foreground">{PASSWORD_MIN}–128 karakter.</p>}</div>
    {askCode && <div className="space-y-2"><Label htmlFor="setupCode">Kode setup</Label><Input id="setupCode" name="setupCode" defaultValue={codeFromInstaller} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={256} aria-describedby="setup-code-help" /><p id="setup-code-help" className="text-xs text-muted-foreground">Ada di kit pemulihan dari installer.</p></div>}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <Button type="submit">{busy ? 'Memproses…' : screen.submit}</Button>
    {screen.action === 'login' && <p className="text-sm text-muted-foreground">Lupa kata sandi? Hubungi admin untuk mengatur ulang kata sandi Anda.</p>}
  </fieldset></form>
}

/**
 * The same screen serves the forced change after an admin sets a temporary password, and a change the user chose from the menu.
 * A forced change cannot be cancelled (every page sends the user back here), so it offers to sign out instead.
 */
function PasswordPage() {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined)
  useEffect(() => {
    request<{ user: AuthUser | null }>('/api/auth/me').then((me) => setUser(me.user), () => setUser(null))
  }, [])
  const [leaving, setLeaving] = useState(false)
  async function logout() {
    setLeaving(true)
    try { await request('/api/auth/logout', 'POST') } finally { window.location.assign('/login') }
  }
  if (user === undefined) return <main className="px-5 py-16" aria-busy="true" />
  const forced = user?.must_change_password === true
  return <main className="px-5 py-16"><Password forced={forced} />
    <p className="mt-6 text-center text-sm">{forced
      ? <button type="button" className="underline disabled:opacity-50" disabled={leaving} onClick={() => void logout()}>{leaving ? 'Keluar…' : 'Keluar'}</button>
      : <a className="underline" href="/login">Batal</a>}</p>
  </main>
}

function AuthPage() {
  const [google, setGoogle] = useState(false)
  useEffect(() => {
    request<{ google?: true }>('/api/auth/me').then(me => setGoogle(me.google === true), () => {})
  }, [])
  const path = window.location.pathname
  if (path === '/password') return <PasswordPage />
  const screen = screens[path as keyof typeof screens] ?? screens['/login']
  return <main className="mx-auto max-w-md space-y-6 px-6 py-20">
    <div className="space-y-3"><h1 className="text-3xl font-semibold tracking-tight">{screen.title}</h1><p className="text-muted-foreground">{screen.intro}</p></div>
    {new URLSearchParams(window.location.search).has('google_error') && <Alert variant="destructive" role="alert"><AlertDescription>{new URLSearchParams(window.location.search).get('google_error') === 'registration_closed' ? 'Pendaftaran ditutup. Hubungi admin untuk membuat akun.' : 'Tidak dapat masuk dengan Google. Coba lagi atau hubungi admin.'}</AlertDescription></Alert>}
    {google && (path === '/login' || path === '/signup') && <Button variant="outline" className="w-full" asChild><a href={`/api/auth/google/start?${new URLSearchParams({ next: nextPath('/login') })}`}>Masuk dengan Google</a></Button>}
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

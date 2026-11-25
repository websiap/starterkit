/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import Password from '@/ui/Password'
import { PasswordInput } from '@/ui/PasswordInput'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { ThemeMenu } from '@/ui/ThemeMenu'
import { request } from '@/ui/shared'
import { siteTitle } from '@/features/site/title'
import { getPublicSettings } from '@/ui/site'
import type { AuthUser } from '@/features/auth/contract'
import { ADMIN_HOME, LOGIN, LOGIN_LABEL, LOGIN_WORD, NORMALIZE_USERNAME, PROJECT } from '@/app.config'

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
const NAME_LABEL = LOGIN_LABEL

const screens = {
  '/login': { title: `Masuk ke ${siteTitle(getPublicSettings())}`, intro: `Gunakan ${LOGIN_WORD} dan kata sandi akun Anda.`, action: 'login', submit: 'Masuk', target: () => nextPath('/login') },
  '/setup': { title: 'Buat admin pertama', intro: 'Akun pertama menjadi admin. Selesaikan sebelum membagikan URL situs.', action: 'register', submit: 'Daftar sebagai admin', target: () => ADMIN_HOME },
  '/signup': { title: `Daftar di ${siteTitle(getPublicSettings())}`, intro: 'Buat akun member baru.', action: 'register', submit: 'Daftar', target: () => { const next = nextPath(''); return next ? `/login?${new URLSearchParams({ next })}` : '/login' } },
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
  const [login, setLogin] = useState('')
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
      ? <Input id="username" name="username" type="email" autoComplete="email" onChange={(event) => setLogin(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={254} />
      : <Input id="username" name="username" autoComplete="username" onChange={(event) => setLogin(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} required inputMode={PROJECT.username?.inputMode}
        {...NORMALIZE_USERNAME ? { maxLength: 80 } : { minLength: 3, maxLength: 40, pattern: '[A-Za-z0-9_\\-]+' }} />}</div>
    <div className="space-y-2"><Label htmlFor="password">Kata sandi</Label>{creating
      ? <NewPasswordField id="password" name="password" required login={login} />
      : <PasswordInput id="password" name="password" autoComplete="current-password" required minLength={1} maxLength={128} />}</div>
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
  return <main className="px-5 py-16"><Password forced={forced} login={user?.username} />
    <p className="mt-6 text-center text-sm">{forced
      ? <button type="button" className="underline disabled:opacity-50" disabled={leaving} onClick={() => void logout()}>{leaving ? 'Keluar…' : 'Keluar'}</button>
      : <a className="underline" href="/login">Batal</a>}</p>
  </main>
}

function AuthPage() {
  const [google, setGoogle] = useState<boolean | undefined>(undefined)
  const [googleError, setGoogleError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setGoogle(undefined)
    setGoogleError('')
    request<{ google?: true }>('/api/auth/me').then(me => {
      if (active) setGoogle(me.google === true)
    }, () => {
      if (active) setGoogleError('Tidak dapat memeriksa login Google. Coba lagi.')
    })
    return () => { active = false }
  }, [attempt])
  const path = window.location.pathname
  if (path === '/password') return <PasswordPage />
  const settings = getPublicSettings()
  const googleOnly = settings['auth.loginMode'] === 'google-only' && (path === '/login' || path === '/signup')
  const params = new URLSearchParams(window.location.search)
  const admin = googleOnly && params.get('admin') === '1'
  const next = nextPath('')
  const loginParams = new URLSearchParams(next ? { next } : {})
  const backLink = `/login${loginParams.size ? `?${loginParams}` : ''}`
  loginParams.set('admin', '1')
  const screen = screens[path as keyof typeof screens] ?? screens['/login']
  const showGoogle = !admin && (path === '/login' || path === '/signup')
  return <main className="mx-auto max-w-md space-y-6 px-6 py-20">
    <div className="space-y-3"><h1 className="text-3xl font-semibold tracking-tight">{admin ? 'Masuk sebagai admin' : googleOnly ? screens['/login'].title : screen.title}</h1><p className="text-muted-foreground">{admin ? `Gunakan ${LOGIN_WORD} dan kata sandi admin Anda.` : googleOnly ? 'Gunakan akun Google Anda untuk masuk.' : screen.intro}</p></div>
    {params.has('google_error') && <Alert variant="destructive" role="alert"><AlertDescription>{params.get('google_error') === 'registration_closed' ? 'Pendaftaran ditutup. Hubungi admin untuk membuat akun.' : 'Tidak dapat masuk dengan Google. Coba lagi atau hubungi admin.'}</AlertDescription></Alert>}
    {showGoogle && <>
      {googleError ? <Alert variant="destructive" role="alert"><AlertDescription className="space-y-3"><p>{googleError}</p><Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)}>Coba lagi</Button></AlertDescription></Alert> : google === undefined ? <p role="status" className="text-sm text-muted-foreground">Memeriksa login Google…</p> : google ? <Button variant={googleOnly ? 'default' : 'outline'} className="w-full" asChild><a href={`/api/auth/google/start?${new URLSearchParams({ next: nextPath('/login') })}`}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" className="size-5 shrink-0" aria-hidden="true" focusable="false">
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
        </svg>
        Masuk dengan Google
      </a></Button> : googleOnly ? <Alert role="alert"><AlertDescription className="space-y-3"><p>Login Google belum tersedia. Coba lagi atau hubungi admin.</p><Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)}>Coba lagi</Button></AlertDescription></Alert> : null}
      {googleOnly && <p className="text-sm text-muted-foreground">{settings['auth.publicSignup'] ? 'Belum punya akun? Akun member akan dibuat saat pertama kali masuk dengan Google.' : 'Hanya akun terdaftar yang dapat masuk. Untuk akun baru, hubungi admin.'}</p>}
    </>}
    {(!googleOnly || admin) && <CredentialsForm screen={admin ? screens['/login'] : screen} />}
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {googleOnly && (admin ? <a className="underline" href={backLink}>Kembali ke login Google</a> : <a className="underline" href={`/login?${loginParams}`}>Masuk sebagai admin</a>)}
      {!googleOnly && path === '/login' && settings['auth.publicSignup'] && <a className="underline" href={`/signup${next ? `?${new URLSearchParams({ next })}` : ''}`}>Buat akun</a>}
      {!googleOnly && path === '/signup' && <a className="underline" href={backLink}>Sudah punya akun? Masuk</a>}
      <a className="underline" href="/">Kembali ke situs</a>
    </div>
  </main>
}

createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <AuthPage />
</>)

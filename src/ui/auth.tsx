/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Mail, User } from 'lucide-react'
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
import { brandOf } from '@/features/brand/brand'
import { BrandLogo } from '@/features/brand/Logo'
import type { AuthRole, AuthUser } from '@/features/auth/contract'
import { ADDS_BY_GOOGLE, ADMIN_HOME, LOGIN, LOGIN_LABEL, LOGIN_WORD, NORMALIZE_USERNAME, PROJECT, SITE_LINK, authScreenText, pinOf, roleLabel, secretLabel, secretWord, you } from '@/app.config'
import { t } from '@/locale'
import { rich } from '@/ui/rich'

/**
 * Only follow `?next=` to a path on this site (a public page may send a visitor to log in and come back), never to
 * another origin. Without it, `/login`: the server sends a signed-in user to their home (`/app`, or what the filter
 * `auth.homeAfterLogin` returns).
 */
function nextPath(fallback: string) {
  const next = new URLSearchParams(window.location.search).get('next')
  return next && /^\/(?![/\\])[^\\\s]*$/.test(next) ? next : fallback
}

/** The uploaded logo above an account screen's heading (nothing without one). */
function ScreenLogo() {
  const settings = getPublicSettings()
  const { logo } = brandOf(settings)
  return logo ? <BrandLogo logo={logo} alt={siteTitle(settings)} className="h-12 w-auto max-w-full object-contain object-left" /> : null
}

const BY_EMAIL = LOGIN === 'email'
const NAME_LABEL = LOGIN_LABEL

/** With ProjectConfig `memberPin`, /login asks for a PIN; admins use `/login?admin=1`, as in Google-only mode. */
const PIN_LOGIN = pinOf('member') !== undefined

/** The setup screen and the login's forgotten-password line for `role`, with the project's `authScreens` over them. */
const authText = (role: AuthRole) => authScreenText(PROJECT.authScreens, {
  setup: { title: t('Buat {admin} pertama', { admin: roleLabel('admin') }), intro: t('Akun pertama menjadi {admin}. Selesaikan sebelum membagikan URL situs.', { admin: roleLabel('admin') }), submit: t('Daftar sebagai {admin}', { admin: roleLabel('admin') }) },
  forgotPassword: you('Lupa {word}? Hubungi {admin} untuk mengatur ulang {word} Anda.', pinOf(role) ? 'Lupa {word}? Hubungi {admin} untuk mengatur ulang {word} kamu.' : 'Lupa {word}? Hubungi {admin} untuk mengatur ulang {word}mu.', { word: secretWord(role), admin: roleLabel('admin') }),
})
const SETUP_TEXT = authText('admin').setup

const screens = {
  '/login': { title: t('Masuk ke {site}', { site: siteTitle(getPublicSettings()) }), intro: you('Gunakan {loginWord} dan {word} akun Anda.', 'Gunakan {loginWord} dan {word} akunmu.', { loginWord: LOGIN_WORD, word: secretWord('member') }), action: 'login', submit: t('Masuk'), target: () => nextPath('/login') },
  '/setup': { title: SETUP_TEXT.title, intro: SETUP_TEXT.intro, action: 'register', submit: SETUP_TEXT.submit, target: () => ADMIN_HOME },
  '/signup': { title: t('Daftar di {site}', { site: siteTitle(getPublicSettings()) }), intro: t('Buat akun {member} baru.', { member: roleLabel('member') }), action: 'register', submit: t('Daftar'), target: () => nextPath('/login') },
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

/**
 * The recovery link is `/recover#recovery=<code>` (README, "Admin recovery"). The code is taken out of the address bar
 * at once, so it stays out of the history and of a screenshot of the page.
 */
const recoveryFromLink = (() => {
  const code = new URLSearchParams(window.location.hash.slice(1)).get('recovery') ?? ''
  if (code) history.replaceState(null, '', window.location.pathname + window.location.search)
  return code
})()

type RecoveryAdmin = { id: number; name: string }

/**
 * Admin recovery (only served while the Worker has ADMIN_RECOVERY_CODE). Step 1 checks the code and lists the active
 * admins, so a forgotten name is no obstacle; step 2 sets the chosen admin's name and password.
 */
function RecoverPage() {
  const [code, setCode] = useState(recoveryFromLink)
  const [admins, setAdmins] = useState<RecoveryAdmin[] | null>(null)
  const [chosen, setChosen] = useState<RecoveryAdmin | null>(null)
  const [name, setName] = useState('')
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function choose(admin: RecoveryAdmin) { setChosen(admin); setName(admin.name) }
  async function check(value: string) {
    setBusy(true); setError('')
    try {
      const result = await request<{ admins: RecoveryAdmin[] }>('/api/auth/recovery', 'POST', { code: value })
      setAdmins(result.admins)
      if (result.admins.length === 1) choose(result.admins[0]!)
    } catch (error) { setError(error instanceof Error ? error.message : t('Tidak dapat terhubung.')) } finally { setBusy(false) }
  }
  useEffect(() => { if (recoveryFromLink) void check(recoveryFromLink) }, [])

  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!chosen) return
    const password = new FormData(event.currentTarget).get('password')
    setBusy(true); setError('')
    try {
      await request('/api/auth/recovery', 'POST', { code, id: chosen.id, name, password })
      setDone(name)
    } catch (error) { setError(error instanceof Error ? error.message : t('Tidak dapat terhubung.')) } finally { setBusy(false) }
  }

  const alert = error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>
  return <main className="mx-auto max-w-md space-y-6 px-6 py-20">
    <ScreenLogo />
    <div className="space-y-3"><h1 className="text-3xl font-semibold tracking-tight">{t('Pulihkan akun {admin}', { admin: roleLabel('admin') })}</h1>
      <p className="text-muted-foreground">{done ? t('Akun {admin} sudah dipulihkan.', { admin: roleLabel('admin') }) : admins ? t('Pilih {admin}, lalu atur {loginWord} dan kata sandi barunya. Semua sesi lama akun itu akan berakhir.', { admin: roleLabel('admin'), loginWord: LOGIN_WORD }) : t('Masukkan kode pemulihan dari pemilik akun Cloudflare aplikasi ini.')}</p></div>
    {done ? <div className="space-y-4">
      <Alert role="status"><AlertDescription><p>{rich('Masuk dengan {loginWord} {login} dan kata sandi baru. Kode pemulihan ini tidak bisa dipakai lagi.', { loginWord: LOGIN_WORD, login: <strong className="break-all">{done}</strong> })}</p></AlertDescription></Alert>
      <Button asChild className="w-full"><a href="/login">{t('Masuk')}</a></Button>
    </div> : !admins ? <form onSubmit={(event) => { event.preventDefault(); void check(code) }}><fieldset disabled={busy} className="grid gap-5">
      <div className="space-y-2"><Label htmlFor="recovery-code">{t('Kode pemulihan')}</Label>
        <Input id="recovery-code" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={256} /></div>
      {alert}
      <Button type="submit">{busy ? t('Memeriksa…') : t('Lanjutkan')}</Button>
    </fieldset></form> : admins.length === 0 ? <Alert role="alert"><AlertDescription>{t('Tidak ada akun {admin} aktif yang bisa dipulihkan.', { admin: roleLabel('admin') })}</AlertDescription></Alert>
      : <form onSubmit={recover}><fieldset disabled={busy} className="grid gap-5">
      {admins.length > 1 && <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">{t('Akun {admin}', { admin: roleLabel('admin') })}</legend>
        {admins.map((admin) => <label key={admin.id} className="flex items-center gap-2 text-sm">
          <input type="radio" name="admin" value={admin.id} checked={chosen?.id === admin.id} onChange={() => choose(admin)} required className="size-4 accent-primary" />
          <span className="break-all">{admin.name}</span></label>)}
      </fieldset>}
      {chosen && <>
        <div className="space-y-2"><Label htmlFor="recovery-name">{NAME_LABEL}</Label>
          <Input id="recovery-name" name="username" value={name} onChange={(event) => setName(event.target.value)} type={BY_EMAIL ? 'email' : 'text'} autoComplete={BY_EMAIL ? 'email' : 'username'} autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={BY_EMAIL ? 254 : 80} aria-describedby="recovery-name-help" />
          <p id="recovery-name-help" className="text-xs text-muted-foreground">{t('Ubah bila perlu. Ini {loginWord} untuk masuk.', { loginWord: LOGIN_WORD })}</p></div>
        <div className="space-y-2"><Label htmlFor="password">{t('Kata sandi baru')}</Label><NewPasswordField id="password" name="password" required login={name} /></div>
      </>}
      {alert}
      <Button type="submit" disabled={!chosen}>{busy ? t('Menyimpan…') : t('Pulihkan akun')}</Button>
    </fieldset></form>}
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm"><a className="underline" href="/login">{t('Kembali ke login')}</a></div>
  </main>
}

function useSetupCodeRequired(active: boolean) {
  const [required, setRequired] = useState(false)
  useEffect(() => {
    if (!active) return
    request<{ setupCode?: true }>('/api/auth/me').then((me) => setRequired(me.setupCode === true), () => {})
  }, [active])
  return required
}

/** `role`: whose password or PIN the form asks for. */
function CredentialsForm({ screen, role }: { screen: (typeof screens)[keyof typeof screens]; role: AuthRole }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const creating = screen.action === 'register'
  const [login, setLogin] = useState('')
  const askCode = useSetupCodeRequired(screen === screens['/setup'])
  const forgotPassword = authText(role).forgotPassword
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await request(`/api/auth/${screen.action}`, 'POST', { username: data.get('username'), password: data.get('password'), ...(askCode ? { setupCode: data.get('setupCode') } : {}) })
      window.location.assign(screen.target())
    } catch (error) { setError(error instanceof Error ? error.message : t('Tidak dapat terhubung.')); setBusy(false) }
  }
  return <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-5">
    <div className="space-y-2"><Label htmlFor="username">{NAME_LABEL}</Label><div className="relative">
      {BY_EMAIL ? <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /> : <User className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />}
      {BY_EMAIL
      ? <Input id="username" name="username" type="email" autoComplete="email" className="pl-9" onChange={(event) => setLogin(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={254} />
      : <Input id="username" name="username" autoComplete="username" className="pl-9" onChange={(event) => setLogin(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} required inputMode={PROJECT.username?.inputMode}
        {...NORMALIZE_USERNAME ? { maxLength: 80 } : { minLength: 3, maxLength: 40, pattern: '[A-Za-z0-9_\\-]+' }} />}</div></div>
    <div className="space-y-2"><Label htmlFor="password">{secretLabel(role)}</Label>{creating
      ? <NewPasswordField pin={pinOf(role)} id="password" name="password" required login={login} />
      : <PasswordInput pin={pinOf(role)} id="password" name="password" autoComplete="current-password" required minLength={1} maxLength={128} />}</div>
    {askCode && <div className="space-y-2"><Label htmlFor="setupCode">{t('Kode setup')}</Label><Input id="setupCode" name="setupCode" defaultValue={codeFromInstaller} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={256} aria-describedby="setup-code-help" /><p id="setup-code-help" className="text-xs text-muted-foreground">{t('Ada di kit pemulihan dari installer.')}</p></div>}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <Button type="submit">{busy ? t('Memproses…') : screen.submit}</Button>
    {screen.action === 'login' && forgotPassword && <p className="text-sm text-muted-foreground">{forgotPassword}</p>}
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
  return <main className="px-5 py-16"><div className="mx-auto mb-6 max-w-xl"><ScreenLogo /></div><Password forced={forced} login={user?.username} role={user?.role} />
    <p className="mt-6 text-center text-sm">{forced
      ? <button type="button" className="underline disabled:opacity-50" disabled={leaving} onClick={() => void logout()}>{leaving ? t('Keluar…') : t('Keluar')}</button>
      : <a className="underline" href="/login">{t('Batal')}</a>}</p>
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
      if (active) setGoogleError(t('Tidak dapat memeriksa login Google. Coba lagi.'))
    })
    return () => { active = false }
  }, [attempt])
  const path = window.location.pathname
  if (path === '/password') return <PasswordPage />
  if (path === '/recover') return <RecoverPage />
  const settings = getPublicSettings()
  const googleOnly = settings['auth.loginMode'] === 'google-only' && (path === '/login' || path === '/signup')
  const params = new URLSearchParams(window.location.search)
  const admin = (googleOnly || (PIN_LOGIN && path === '/login')) && params.get('admin') === '1'
  const next = nextPath('')
  const loginParams = new URLSearchParams(next ? { next } : {})
  const backLink = `/login${loginParams.size ? `?${loginParams}` : ''}`
  loginParams.set('admin', '1')
  const screen = screens[path as keyof typeof screens] ?? screens['/login']
  const showGoogle = !admin && (path === '/login' || path === '/signup')
  return <main className="mx-auto max-w-md space-y-6 px-6 py-20">
    <ScreenLogo />
    <div className="space-y-3"><h1 className="text-3xl font-semibold tracking-tight">{admin ? t('Masuk sebagai {admin}', { admin: roleLabel('admin') }) : googleOnly ? screens['/login'].title : screen.title}</h1><p className="text-muted-foreground">{admin ? you('Gunakan {loginWord} dan kata sandi {admin} Anda.', 'Gunakan {loginWord} dan kata sandi {admin}mu.', { loginWord: LOGIN_WORD, admin: roleLabel('admin') }) : googleOnly ? you('Gunakan akun Google Anda untuk masuk.', 'Gunakan akun Googlemu untuk masuk.') : screen.intro}</p></div>
    {params.has('google_error') && <Alert variant="destructive" role="alert"><AlertDescription>{params.get('google_error') === 'registration_closed' ? googleOnly && ADDS_BY_GOOGLE ? you('Akun Google ini belum terdaftar. Minta {admin} menambahkan email Google Anda, atau masuk dengan akun Google lain.', 'Akun Google ini belum terdaftar. Minta {admin} menambahkan email Googlemu, atau masuk dengan akun Google lain.', { admin: roleLabel('admin') }) : t('Pendaftaran ditutup. Hubungi {admin} untuk membuat akun.', { admin: roleLabel('admin') }) : t('Tidak dapat masuk dengan Google. Coba lagi atau hubungi {admin}.', { admin: roleLabel('admin') })}</AlertDescription></Alert>}
    {showGoogle && <>
      {googleError ? <Alert variant="destructive" role="alert"><AlertDescription className="space-y-3"><p>{googleError}</p><Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('Coba lagi')}</Button></AlertDescription></Alert> : google === undefined ? <p role="status" className="text-sm text-muted-foreground">{t('Memeriksa login Google…')}</p> : google ? <Button variant={googleOnly ? 'default' : 'outline'} className="w-full" asChild><a href={`/api/auth/google/start?${new URLSearchParams({ next: nextPath('/login') })}`}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" className="size-5 shrink-0" aria-hidden="true" focusable="false">
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
        </svg>
        {t('Masuk dengan Google')}
      </a></Button> : googleOnly ? <Alert role="alert"><AlertDescription className="space-y-3"><p>{t('Login Google belum tersedia. Coba lagi atau hubungi {admin}.', { admin: roleLabel('admin') })}</p><Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('Coba lagi')}</Button></AlertDescription></Alert> : null}
      {googleOnly && <p className="text-sm text-muted-foreground">{settings['auth.publicSignup'] ? t('Belum punya akun? Akun {member} akan dibuat saat pertama kali masuk dengan Google.', { member: roleLabel('member') }) : ADDS_BY_GOOGLE ? you('Belum punya akun? Minta {admin} menambahkan email Google Anda.', 'Belum punya akun? Minta {admin} menambahkan email Googlemu.', { admin: roleLabel('admin') }) : t('Hanya akun terdaftar yang dapat masuk. Untuk akun baru, hubungi {admin}.', { admin: roleLabel('admin') })}</p>}
    </>}
    {(!googleOnly || admin) && <CredentialsForm key={String(admin)} screen={admin ? screens['/login'] : screen} role={admin || path === '/setup' ? 'admin' : 'member'} />}
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {googleOnly && (admin ? <a className="underline" href={backLink}>{t('Kembali ke login Google')}</a> : <a className="underline" href={`/login?${loginParams}`}>{t('Masuk sebagai {admin}', { admin: roleLabel('admin') })}</a>)}
      {!googleOnly && PIN_LOGIN && path === '/login' && <a className="underline" href={admin ? backLink : `/login?${loginParams}`}>{admin ? t('Masuk dengan PIN') : t('Masuk sebagai {admin}', { admin: roleLabel('admin') })}</a>}
      {!googleOnly && path === '/login' && settings['auth.publicSignup'] && <a className="underline" href={`/signup${next ? `?${new URLSearchParams({ next })}` : ''}`}>{t('Buat akun')}</a>}
      {!googleOnly && path === '/signup' && <a className="underline" href={backLink}>{t('Sudah punya akun? Masuk')}</a>}
      {SITE_LINK && <a className="underline" href="/">{t('Kembali ke situs')}</a>}
    </div>
  </main>
}

createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <AuthPage />
</>)

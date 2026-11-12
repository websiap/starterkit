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

/** Only follow safe relative paths into the SPAs or public /q/, never to another origin. */
function safeNextPath(fallback: string) {
  const next = new URLSearchParams(window.location.search).get('next')
  if (!next) return fallback
  if (next.startsWith('//') || next.includes('\\') || /[\r\n]/.test(next)) return fallback
  if (/^\/(app|admin|q\/[a-zA-Z0-9._-]+)(\/.*)?$/.test(next)) return next
  return fallback
}

const screens = {
  '/login': { title: `Masuk ke ${siteTitle(getPublicSettings())}`, intro: 'Gunakan email dan kata sandi akun Anda.', action: 'login', submit: 'Masuk' },
  '/setup': { title: 'Buat admin pertama', intro: 'Akun pertama menjadi super admin. Selesaikan sebelum membagikan URL situs.', action: 'register', submit: 'Daftar sebagai admin' },
} as const

function CredentialsForm({ screen }: { screen: (typeof screens)[keyof typeof screens] }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const creating = screen.action === 'register'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await request<{ user: AuthUser }>(`/api/auth/${screen.action}`, 'POST', {
        email: data.get('email'),
        password: data.get('password'),
      })
      const defaultTarget = result.user.role === 'admin' ? '/admin' : '/app'
      window.location.assign(safeNextPath(defaultTarget))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tidak dapat terhubung.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="grid gap-5">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Kata sandi</Label>
          <PasswordInput id="password" name="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={8} maxLength={128} aria-describedby={creating ? 'password-help' : undefined} />
          {creating && <p id="password-help" className="text-xs text-muted-foreground">8–128 karakter.</p>}
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button type="submit">{busy ? 'Memproses…' : screen.submit}</Button>
        {screen.action === 'login' && <p className="text-sm text-muted-foreground">Lupa kata sandi? Hubungi admin untuk mengatur ulang kata sandi Anda.</p>}
      </fieldset>
    </form>
  )
}

function ActivateForm() {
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
  return (
    <main className="px-5 py-16">
      <Password forced={forced} />
      <p className="mt-6 text-center text-sm">
        {forced ? (
          <button type="button" className="underline disabled:opacity-50" disabled={leaving} onClick={() => void logout()}>
            {leaving ? 'Keluar…' : 'Keluar'}
          </button>
        ) : (
          <a className="underline" href="/app">Batal</a>
        )}
      </p>
    </main>
  )
}

function AuthPage() {
  const path = window.location.pathname
  if (path === '/activate') return <ActivateForm />
  if (path === '/password') return <PasswordPage />
  const screen = screens[path as keyof typeof screens] ?? screens['/login']
  return (
    <main className="mx-auto max-w-md space-y-6 px-6 py-20">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">{screen.title}</h1>
        <p className="text-muted-foreground">{screen.intro}</p>
      </div>
      <CredentialsForm screen={screen} />
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <a className="underline" href="/">Kembali ke situs</a>
      </div>
    </main>
  )
}

createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <AuthPage />
</>)

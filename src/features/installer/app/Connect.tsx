/** @jsxImportSource react */
import { useId, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Check, ChevronRight, Copy, ExternalLink, KeyRound, Loader2, LogIn } from 'lucide-react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import type { Workspace } from '@/ui/shared'
import { TOKEN_NOTICE, type InstallerConfig } from '../contract'
import { CAN_LABELS, connections, openMember, prepareConnection, saveConnection, subscribe, vaultStatus, type Connection, type NewToken, type VaultStatus } from '../deploy/connections'
import { apiTokenLink, startOAuth } from '../deploy/oauth'

// Connecting Cloudflare, shared by every page of /app: the form, and adding the token it gives to the member's store.

/**
 * The app (and Worker name and account, for an upgrade) to open with, from `?app=&worker=&account=`, kept across the
 * OAuth round trip; or another page of /app to go back to once connected (`returnTo`, a tab of an app's sheet).
 */
export type Wanted = { app: string; worker: string; account?: string; returnTo?: string }

export const isWanted = (value: unknown): value is Wanted =>
  !!value && typeof (value as Wanted).app === 'string' && typeof (value as Wanted).worker === 'string'
    && ((value as Wanted).account === undefined || typeof (value as Wanted).account === 'string')
    && ((value as Wanted).returnTo === undefined || /^\/app(\/[a-z/-]+)?(\?[\w=&%.-]*)?$/.test((value as Wanted).returnTo!))

export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path)
  const body = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Permintaan gagal. Coba lagi.')
  return body
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Copies `text` to the clipboard with brief inline feedback and a toast fallback on failure. */
export function CopyButton({ text, label = 'Salin', copiedLabel = 'Disalin', toastMessage = 'Disalin ke papan klip.', size = 'sm', variant = 'outline', className }: {
  text: string
  label?: string
  copiedLabel?: string
  toastMessage?: string
  size?: 'xs' | 'sm' | 'default' | 'icon' | 'icon-sm'
  variant?: 'outline' | 'ghost' | 'secondary'
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      toast.success(toastMessage)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Tidak bisa menyalin otomatis. Salin teks secara manual.')
    }
  }
  const iconOnly = size === 'icon' || size === 'icon-sm'
  return <Button type="button" size={size} variant={variant} className={className} aria-label={iconOnly ? (copied ? copiedLabel : label) : undefined} onClick={() => void copy()}>
    {copied ? <Check className="text-primary" /> : <Copy />}
    {!iconOnly && (copied ? copiedLabel : label)}
  </Button>
}

/** The signed-in member's connections, kept in step across the page. */
export function useConnections(): Connection[] {
  const { user } = useOutletContext<Workspace>()
  openMember(String(user.id))
  return useSyncExternalStore(subscribe, connections)
}

/** The member's vault on this page (deploy/connections.ts). */
export function useVault(): VaultStatus {
  useConnections()
  return useSyncExternalStore(subscribe, vaultStatus)
}

type Loss = Awaited<ReturnType<typeof prepareConnection>>['losses']

/**
 * Adds a token to the store: tests it, asks first when it would take a permission away from an account, then saves.
 * Render `dialog`. `add` resolves to the saved connection, or null when it failed (`error`) or was not confirmed.
 */
export function useAddToken() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<{ connection: Connection; losses: Loss; resolve: (saved: Connection | null) => void } | null>(null)

  async function add(token: NewToken): Promise<Connection | null> {
    setBusy(true)
    setError('')
    try {
      const { connection, losses } = await prepareConnection(token)
      if (!losses.length) { saveConnection(connection); return connection }
      return await new Promise<Connection | null>(resolve => setPending({ connection, losses, resolve }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Token tidak bisa dipakai.')
      return null
    } finally { setBusy(false) }
  }

  function settle(confirmed: boolean) {
    if (!pending) return
    if (confirmed) saveConnection(pending.connection)
    pending.resolve(confirmed ? pending.connection : null)
    setPending(null)
  }

  const dialog = <AlertDialog open={pending !== null} onOpenChange={open => { if (!open) settle(false) }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Ganti token akun ini?</AlertDialogTitle>
        <AlertDialogDescription asChild><div className="space-y-2">
          <p>Satu akun Cloudflare memakai satu token. Token baru ini tidak punya izin yang dimiliki token sekarang:</p>
          <ul className="list-disc pl-5">{pending?.losses.map(({ account, lost }) =>
            <li key={account.id}><strong>{account.name}</strong>: {lost.map(key => CAN_LABELS[key]).join(', ')}</li>)}</ul>
        </div></AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Tetap pakai token lama</AlertDialogCancel>
        <AlertDialogAction onClick={() => settle(true)}>Ganti</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>

  return { add, busy, error, dialog }
}

/** What each way of connecting asks Cloudflare for, behind a disclosure. */
function Permissions({ oauth }: { oauth: boolean }) {
  return <details className="group text-sm text-muted-foreground">
    <summary className="flex cursor-pointer list-none items-center gap-1 select-none hover:text-foreground"><ChevronRight className="size-4 transition group-open:rotate-90" />Izin yang diminta</summary>
    <ul className="mt-2 list-disc space-y-1 pl-9">
      {oauth && <li><strong>Login Cloudflare</strong>: Workers Admin, R2, KV, Vectorize, dan membaca statistik akun. Cabut kapan saja di dasbor Cloudflare, <em>My Profile → Access Management → Connected Applications</em>.</li>}
      <li><strong>API token</strong>: Workers Scripts, R2, Vectorize, dan KV edit; Account Settings dan Account Analytics read; Zone read, DNS edit, dan Workers Routes edit untuk domain sendiri. Link di atas sudah mengisinya; sebaiknya beri tanggal kedaluwarsa.</li>
      <li>{TOKEN_NOTICE}</li>
    </ul>
  </details>
}

/**
 * "Hubungkan Cloudflare": OAuth (an hour, never remembered) and an API token made with the prefilled link (it may go
 * into the vault), side by side. `apiOnly` when the action needs the token's zone permissions, which OAuth does not ask for.
 */
export function Connect({ config, onConnected, busy, setBusy, resume, apiOnly = false }: { config: InstallerConfig; onConnected: (token: NewToken) => void; busy: boolean; setBusy: (busy: boolean) => void; resume: Wanted; apiOnly?: boolean }) {
  const tokenId = useId()
  const rememberId = useId()
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const [showTokenMobile, setShowTokenMobile] = useState(false)
  const vault = useVault()
  const oauth = !!config.oauthClientId && !apiOnly
  function submit(event: FormEvent) {
    event.preventDefault()
    onConnected({ token: token.trim(), expiresAt: Date.now() + 365 * 86400_000, via: 'token', remember: remember && vault.state === 'open' })
  }
  const card = 'flex flex-col gap-3 rounded-lg border p-4'
  return <div className="space-y-3">
    <div className={oauth ? 'grid gap-3 md:grid-cols-2' : ''}>
      {oauth && <div className={`${card} border-primary/30 bg-primary/[0.02]`}>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 font-medium"><LogIn className="size-4" />Login Cloudflare</h3>
            <Badge variant="secondary" className="text-[11px]">Direkomendasikan · 1 klik</Badge>
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
            <li>Paling cepat, cukup izinkan di Cloudflare</li>
            <li>Berlaku satu jam, hanya di tab ini</li>
            <li>Alamat di subdomain workers.dev</li>
          </ul>
        </div>
        <Button className="mt-auto w-full sm:w-auto sm:self-start" disabled={busy} onClick={() => { setBusy(true); void startOAuth(config.oauthClientId!, resume) }}>{busy ? <Loader2 className="animate-spin" /> : <LogIn />}Hubungkan</Button>
      </div>}

      {oauth && !showTokenMobile && <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 w-full justify-between py-2.5 text-left whitespace-normal md:hidden" onClick={() => setShowTokenMobile(true)}>
        <span className="flex min-w-0 items-center gap-2"><KeyRound className="size-4 shrink-0" /><span>Atau pakai API token (domain sendiri / sinkronisasi)</span></span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </Button>}

      <form className={`${card} ${oauth && !showTokenMobile ? 'hidden md:flex' : ''}`} onSubmit={submit}>
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 font-medium"><KeyRound className="size-4" />API token</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
            <li>Bisa memakai domain sendiri</li>
            <li>Kedaluwarsa sesuai pilihan Anda</li>
            <li>Bisa dipakai juga di perangkat lain</li>
          </ul>
        </div>
        <div className="space-y-2 rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
          <Button size="sm" variant="outline" className="w-full sm:w-auto" asChild><a href={apiTokenLink()} target="_blank" rel="noreferrer"><ExternalLink />Buat token di Cloudflare</a></Button>
          <ol className="list-decimal space-y-0.5 pl-4">
            <li>Masuk ke Cloudflare lewat tombol di atas (izin sudah diisi otomatis).</li>
            <li>Gulir ke bawah, tekan <strong>Continue to summary</strong> lalu <strong>Create Token</strong>.</li>
            <li>Salin tokennya, lalu kembali ke halaman ini dan tempel di bawah.</li>
          </ol>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={tokenId}>Tempel token</Label>
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <PasswordInput id={tokenId} autoComplete="off" value={token} onChange={event => setToken(event.target.value)} required minLength={20} placeholder="Tempel API token Cloudflare" />
            </div>
            <Button type="submit" variant={oauth ? 'outline' : 'default'} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}Pakai</Button>
          </div>
        </div>
        {vault.state === 'open' ? <div className="flex items-center gap-2">
          <Checkbox id={rememberId} checked={remember} onCheckedChange={checked => setRemember(checked === true)} />
          <Label htmlFor={rememberId} className="font-normal">Pakai juga di perangkat lain</Label>
        </div>
          : <p className="text-xs text-muted-foreground">Token hilang saat tab ditutup. Untuk memakainya juga di perangkat lain, aktifkan sinkronisasi di halaman <Link className="underline" to="/app/akun">Akun Cloudflare</Link>.</p>}
      </form>
    </div>
    <Permissions oauth={oauth} />
  </div>
}

/** @jsxImportSource react */
import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { KeyRound, Loader2 } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import type { Workspace } from '@/ui/shared'
import type { InstallerConfig } from '../contract'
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

/**
 * "Hubungkan Cloudflare": OAuth (an hour, never remembered) or an API token made with the prefilled link (it may be
 * remembered on this device). `apiOnly` when the action needs the token's zone permissions, which OAuth does not ask for.
 */
export function Connect({ config, onConnected, busy, setBusy, resume, apiOnly = false }: { config: InstallerConfig; onConnected: (token: NewToken) => void; busy: boolean; setBusy: (busy: boolean) => void; resume: Wanted; apiOnly?: boolean }) {
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const vault = useVault()
  const oauth = !!config.oauthClientId && !apiOnly
  const [manual, setManual] = useState(!oauth)
  function submit(event: FormEvent) {
    event.preventDefault()
    onConnected({ token: token.trim(), expiresAt: Date.now() + 365 * 86400_000, via: 'token', remember: remember && vault.state === 'open' })
  }
  return <div className="space-y-4">
    {oauth && <div className="space-y-2">
      <Button disabled={busy} onClick={() => { setBusy(true); void startOAuth(config.oauthClientId!, resume) }}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Hubungkan Cloudflare</Button>
      <p className="text-sm text-muted-foreground">Cloudflare akan meminta izin <strong>Workers Admin</strong>, <strong>R2</strong>, <strong>KV</strong>, <strong>Vectorize</strong>, dan membaca statistik akun. Akses berlaku satu jam, hanya di tab ini, dan tidak disimpan installer. Untuk domain sendiri, pakai API token. Cabut kapan saja di dasbor Cloudflare, menu <em>My Profile → Access Management → Connected Applications</em>.</p>
    </div>}
    {oauth && !manual && <button type="button" className="text-sm underline" onClick={() => setManual(true)}>Pakai API token sendiri</button>}
    {manual && <form className="space-y-3" onSubmit={submit}>
      <Label htmlFor="api-token">API token Cloudflare</Label>
      <p className="text-sm text-muted-foreground"><a className="underline" href={apiTokenLink()} target="_blank" rel="noreferrer">Buat token</a> dengan izin yang sudah diisi (Workers Scripts, R2, Vectorize, dan KV edit, Account Settings dan Account Analytics read, Zone read, DNS edit, Workers Routes edit), sebaiknya dengan tanggal kedaluwarsa. Satu token bisa dipakai untuk semua aksi di akun itu.</p>
      <div className="flex gap-2">
        <Input id="api-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} required minLength={20} />
        <Button type="submit" variant="outline" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}Pakai token</Button>
      </div>
      {vault.state === 'open' ? <div className="flex items-start gap-2">
        <Checkbox id="remember-token" checked={remember} onCheckedChange={checked => setRemember(checked === true)} />
        <div className="space-y-1">
          <Label htmlFor="remember-token" className="font-normal">Simpan di brankas</Label>
          <p className="text-xs text-muted-foreground">Terenkripsi dengan sandi brankas Anda, jadi bisa dipakai di perangkat lain tanpa memasukkan token lagi. Installer tidak bisa membukanya. Tanpa centang, token hilang saat tab ditutup.</p>
        </div>
      </div>
        : <p className="text-xs text-muted-foreground">Token hilang saat tab ditutup. Agar tidak perlu memasukkan token lagi, {vault.state === 'locked' ? 'buka' : 'buat'} brankas token di halaman <Link className="underline" to="/app/akun">Akun Cloudflare</Link>.</p>}
    </form>}
  </div>
}

/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, CircleAlert, Cloud, KeyRound, Loader2, X } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import type { InstallerConfig } from '../contract'
import { CAN_LABELS, forgetAccount, isActive, type Account, type Can, type Connection } from '../deploy/connections'
import { Connect, useAddToken, useConnections, useVault, type Wanted } from './Connect'

// The member's Cloudflare accounts in /app: a strip above the launcher (to the accounts page, AccountsPage.tsx), the
// account bar of an app's sheet, and the inline panel it shows when an action needs a token it does not have.

export type AccountStatus = { connection: Connection | null; active: boolean; can: Can | null }

export function accountStatus(list: Connection[], accountId: string, now = Date.now()): AccountStatus {
  const connection = list.find(entry => entry.accounts.some(account => account.id === accountId)) ?? null
  const active = !!connection && isActive(connection, now)
  return { connection, active, can: active ? connection!.can[accountId] ?? null : null }
}

export const useInstallerConfig = () => useQuery<InstallerConfig>({ queryKey: ['/api/installer/config'], staleTime: Infinity })

/** `vaultOpen`: a remembered token is in the vault; otherwise in this device's older store (before the vault). */
export const until = (connection: Connection, vaultOpen: boolean) => connection.via === 'oauth'
  ? `Login Cloudflare sampai ${new Date(connection.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
  : !connection.remember ? 'API token, tab ini' : vaultOpen ? 'API token, semua perangkat' : 'API token, perangkat ini'

/** A short badge for one account's token. */
export function TokenBadge({ status }: { status: AccountStatus }) {
  if (status.active) return <Badge variant="secondary" className="gap-1"><span className="size-2 rounded-full bg-emerald-500" />Terhubung</Badge>
  if (status.connection) return <Badge variant="outline" className="gap-1 text-amber-700 dark:text-amber-400"><span className="size-2 rounded-full bg-amber-500" />Koneksi berakhir</Badge>
  return <Badge variant="outline" className="gap-1 text-muted-foreground"><span className="size-2 rounded-full bg-muted-foreground/40" />Belum terhubung</Badge>
}

export function Permissions({ can }: { can: Can | null }) {
  if (!can) return null
  return <ul className="flex flex-wrap gap-1.5 text-xs">{(Object.keys(CAN_LABELS) as (keyof Can)[]).map(key =>
    <li key={key} className={can[key]
      ? 'inline-flex items-center gap-1 rounded-full border border-success/20 bg-success/5 px-2 py-0.5 text-foreground'
      : 'inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-muted-foreground line-through'}>
      {can[key] ? <Check className="size-3 shrink-0 text-success" aria-hidden="true" /> : <X className="size-3 shrink-0" aria-hidden="true" />}
      <span>{CAN_LABELS[key]}</span>
    </li>)}</ul>
}

/**
 * Where an action that needs a Cloudflare token waits for one: says what is missing in `accountName` and offers to
 * connect, then renders `children` once the account's token is active and has `need`.
 */
export function NeedsToken({ accountId, accountName, need, returnTo, children }: { accountId: string; accountName: string; need?: keyof Can; returnTo: string; children: ReactNode }) {
  const status = accountStatus(useConnections(), accountId)
  const config = useInstallerConfig()
  const { add, busy, error, dialog } = useAddToken()
  const [redirecting, setRedirecting] = useState(false)
  if (status.active && (!need || status.can?.[need])) return <>{children}</>
  const message = need === 'zone' ? `Untuk memasang domain di akun ${accountName}, gunakan API token dengan izin domain. Login Cloudflare saja tidak cukup.${status.active ? ' Token baru akan menggantikan token saat ini.' : ''}`
    : !status.connection ? `Hubungkan akun Cloudflare ${accountName} untuk melanjutkan.`
      : !status.active ? `Token akun ${accountName} sudah kedaluwarsa. Hubungkan lagi untuk melanjutkan.`
        : `Token akun ${accountName} tidak punya izin ${CAN_LABELS[need!]}.${need === 'vectorize' ? ' Aplikasi ini butuh izin akun "Vectorize: Edit".' : ''} Hubungkan dengan API token dari link di bawah; token itu menggantikan token sekarang.`
  return <div className="space-y-4 rounded-lg border p-4">
    <p className="flex items-start gap-2 text-sm"><KeyRound className="mt-0.5 size-4 shrink-0" />{message}</p>
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    {config.data ? <Connect config={config.data} busy={busy || redirecting} setBusy={setRedirecting} apiOnly={need === 'zone'}
      resume={{ app: '', worker: '', returnTo } satisfies Wanted} onConnected={token => void add(token)} />
      : <Loader2 className="animate-spin" />}
    {dialog}
  </div>
}

/** Only prompt for access when the member needs it to manage an app, not to open one. */
export function AccountsStrip({ accounts }: { accounts: Account[] }) {
  const list = useConnections()
  if (accounts.every(account => accountStatus(list, account.id).active)) return null
  return <Link to="/app/akun" className="flex items-center gap-2 text-sm text-muted-foreground hover:underline">
    <Cloud className="size-4 shrink-0" />Hubungkan Cloudflare untuk mengelola aplikasi.
  </Link>
}

export function ConnectNew({ onDone, onCancel, returnTo = '/app/akun' }: { onDone?: () => void; onCancel?: () => void; returnTo?: string }) {
  const config = useInstallerConfig()
  const { add, busy, error, dialog } = useAddToken()
  const [redirecting, setRedirecting] = useState(false)
  return <div className="space-y-3">
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    {config.data ? <Connect config={config.data} busy={busy || redirecting} setBusy={setRedirecting} resume={{ app: '', worker: '', returnTo }}
      onConnected={token => void add(token).then(saved => { if (saved) onDone?.() })} /> : <Loader2 className="animate-spin" />}
    {onCancel && <div className="flex justify-end">
      <Button type="button" size="sm" variant="ghost" disabled={busy || redirecting} onClick={onCancel}>Batal</Button>
    </div>}
    {dialog}
  </div>
}

/** Confirmation before forgetting a Cloudflare token (avoids accidental single-tap wipes on phones). */
export function ForgetTokenDialog({ open, onOpenChange, accountName, connection, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountName: string
  connection: Connection | null
  onConfirm: () => void
}) {
  const vault = useVault()
  const synced = connection?.via === 'token' && connection.remember && vault.state === 'open'
  const shared = (connection?.accounts.length ?? 0) > 1
  return <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Putuskan koneksi {accountName}?</AlertDialogTitle>
        <AlertDialogDescription className="wrap-anywhere">
          Token ini akan dihapus dari browser{synced ? ' dan dari sinkronisasi perangkat lain' : ''}.{shared ? ` Semua akun yang memakai token ini akan terputus: ${connection!.accounts.map(item => item.name).join(', ')}.` : ''} Aplikasi tetap berjalan di Cloudflare. Anda bisa menghubungkan kembali akun ini kapan saja.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Batal</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onConfirm}>Putuskan koneksi</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

/** The top of an app's sheet: its Cloudflare account, whether this browser has a token for it, and what it may do. */
export function AccountBar({ accountId, accountName }: { accountId: string; accountName: string }) {
  const status = accountStatus(useConnections(), accountId)
  const [forgetting, setForgetting] = useState(false)
  const lacking = status.can ? (Object.keys(CAN_LABELS) as (keyof Can)[]).filter(key => !status.can![key]) : []
  return <div className="space-y-3 rounded-lg border bg-muted/40 p-3">
    <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <Cloud className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 font-medium wrap-anywhere">{accountName}</span>
        <TokenBadge status={status} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button asChild variant="outline" size="sm"><Link to="/app/akun">Kelola akun</Link></Button>
        {status.connection && <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => setForgetting(true)}>Putuskan koneksi</Button>}
      </div>
    </div>
    {lacking.length > 0 && <p className="text-xs text-muted-foreground">Tanpa izin: {lacking.map(key => CAN_LABELS[key]).join(', ')}</p>}
    <ForgetTokenDialog open={forgetting} onOpenChange={setForgetting} accountName={accountName} connection={status.connection} onConfirm={() => { forgetAccount(accountId); setForgetting(false) }} />
  </div>
}

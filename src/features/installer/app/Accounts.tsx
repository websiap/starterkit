/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, Cloud, KeyRound, Loader2, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import type { InstallerConfig } from '../contract'
import { CAN_LABELS, forgetAccount, isActive, type Account, type Can, type Connection } from '../deploy/connections'
import { Connect, useAddToken, useConnections, type Wanted } from './Connect'

// The member's Cloudflare accounts in /app: a strip above the launcher, a sheet to manage their tokens, and the inline
// panel an app's sheet shows when an action needs a token it does not have.

export type AccountStatus = { connection: Connection | null; active: boolean; can: Can | null }

export function accountStatus(list: Connection[], accountId: string, now = Date.now()): AccountStatus {
  const connection = list.find(entry => entry.accounts.some(account => account.id === accountId)) ?? null
  const active = !!connection && isActive(connection, now)
  return { connection, active, can: active ? connection!.can[accountId] ?? null : null }
}

export const useInstallerConfig = () => useQuery<InstallerConfig>({ queryKey: ['/api/installer/config'], staleTime: Infinity })

const until = (connection: Connection) => connection.via === 'oauth'
  ? `OAuth, sampai ${new Date(connection.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
  : connection.remember ? 'API token, diingat di perangkat ini' : 'API token, tab ini'

/** A short badge for one account's token. */
export function TokenBadge({ status }: { status: AccountStatus }) {
  if (status.active) return <Badge variant="secondary" className="gap-1"><span className="size-2 rounded-full bg-emerald-500" />Terhubung</Badge>
  if (status.connection) return <Badge variant="outline" className="gap-1 text-amber-700 dark:text-amber-400"><span className="size-2 rounded-full bg-amber-500" />Kedaluwarsa</Badge>
  return <Badge variant="outline" className="gap-1 text-muted-foreground"><span className="size-2 rounded-full bg-muted-foreground/40" />Belum terhubung</Badge>
}

function Permissions({ can }: { can: Can | null }) {
  if (!can) return null
  return <ul className="flex flex-wrap gap-1.5 text-xs">{(Object.keys(CAN_LABELS) as (keyof Can)[]).map(key =>
    <li key={key} className={can[key] ? 'text-foreground' : 'text-muted-foreground line-through'}>{CAN_LABELS[key]}</li>)}</ul>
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
  const message = !status.connection ? `Aksi ini butuh token Cloudflare untuk akun ${accountName}.`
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

/** "2 akun Cloudflare · 1 terhubung · Kelola", above the launcher. */
export function AccountsStrip({ accounts, onManage }: { accounts: Account[]; onManage: () => void }) {
  const list = useConnections()
  if (!accounts.length) return null
  const active = accounts.filter(account => accountStatus(list, account.id).active).length
  return <button type="button" onClick={onManage} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 px-4 py-2.5 text-left text-sm transition hover:bg-muted">
    <Cloud className="size-4 text-muted-foreground" />
    <span>{accounts.length} akun Cloudflare</span>
    <span className="text-muted-foreground">·</span>
    <span className={active ? '' : 'text-muted-foreground'}>{active} terhubung</span>
    <span className="ml-auto font-medium underline-offset-4 hover:underline">Kelola token</span>
  </button>
}

function AccountRow({ account }: { account: Account }) {
  const status = accountStatus(useConnections(), account.id)
  const [connecting, setConnecting] = useState(false)
  return <li className="space-y-3 rounded-lg border p-4">
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex-1 font-medium">{account.name}</span>
      <TokenBadge status={status} />
    </div>
    {status.connection && <p className="text-xs text-muted-foreground">{until(status.connection)}{status.connection.accounts.length > 1 ? ` · token yang sama untuk ${status.connection.accounts.length} akun` : ''}</p>}
    <Permissions can={status.can} />
    <div className="flex flex-wrap gap-2">
      {!connecting && <Button size="sm" variant={status.active ? 'outline' : 'default'} onClick={() => setConnecting(true)}><KeyRound />{status.connection ? 'Ganti token' : 'Hubungkan'}</Button>}
      {status.connection && <Button size="sm" variant="ghost" onClick={() => forgetAccount(account.id)}><Trash2 />Lupakan token</Button>}
    </div>
    {connecting && <ConnectNew onDone={() => setConnecting(false)} />}
  </li>
}

function ConnectNew({ onDone, returnTo = '/app?akun=1' }: { onDone?: () => void; returnTo?: string }) {
  const config = useInstallerConfig()
  const { add, busy, error, dialog } = useAddToken()
  const [redirecting, setRedirecting] = useState(false)
  return <div className="space-y-3">
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    {config.data ? <Connect config={config.data} busy={busy || redirecting} setBusy={setRedirecting} resume={{ app: '', worker: '', returnTo }}
      onConnected={token => void add(token).then(saved => { if (saved) onDone?.() })} /> : <Loader2 className="animate-spin" />}
    {dialog}
  </div>
}

/** Every account the member's apps run in, with its token; and a way to connect another one. */
export function AccountsSheet({ open, onOpenChange, accounts }: { open: boolean; onOpenChange: (open: boolean) => void; accounts: Account[] }) {
  const list = useConnections()
  // Accounts a token reaches but no app runs in yet still show: the installer can use them.
  const extra = list.flatMap(entry => entry.accounts).filter((account, index, all) => !accounts.some(known => known.id === account.id) && all.findIndex(other => other.id === account.id) === index)
  const [adding, setAdding] = useState(false)
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-lg">
      <SheetHeader className="border-b pr-12">
        <SheetTitle>Akun Cloudflare</SheetTitle>
        <SheetDescription>Satu token per akun. Token hanya ada di browser ini: per tab, atau diingat di perangkat ini bila Anda memilihnya. Installer tidak menyimpannya.</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <ul className="space-y-3">{[...accounts, ...extra].map(account => <AccountRow key={account.id} account={account} />)}</ul>
        {adding ? <div className="rounded-lg border p-4"><ConnectNew onDone={() => setAdding(false)} /></div>
          : <Button variant="outline" onClick={() => setAdding(true)}><KeyRound />Hubungkan akun lain</Button>}
      </div>
    </SheetContent>
  </Sheet>
}

/** The top of an app's sheet: its Cloudflare account, whether this browser has a token for it, and what it may do. */
export function AccountBar({ accountId, accountName, returnTo }: { accountId: string; accountName: string; returnTo: string }) {
  const status = accountStatus(useConnections(), accountId)
  const [open, setOpen] = useState(false)
  const lacking = status.can ? (Object.keys(CAN_LABELS) as (keyof Can)[]).filter(key => !status.can![key]) : []
  return <div className="space-y-3 rounded-lg border bg-muted/40 px-3 py-2">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <Cloud className="size-4 text-muted-foreground" />
      <span className="min-w-0 truncate">{accountName}</span>
      <TokenBadge status={status} />
      {lacking.length > 0 && <span className="text-xs text-muted-foreground">tanpa izin {lacking.map(key => CAN_LABELS[key]).join(', ')}</span>}
      <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setOpen(value => !value)} aria-expanded={open}>
        {open ? 'Tutup' : status.active ? 'Ganti token' : 'Hubungkan'}
      </Button>
      {status.connection && !open && <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground" onClick={() => forgetAccount(accountId)}>Lupakan</Button>}
    </div>
    {open && <div className="border-t pt-3"><ConnectNew returnTo={returnTo} onDone={() => setOpen(false)} /></div>}
  </div>
}

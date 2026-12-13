/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, BarChart3, CircleAlert, KeyRound, Loader2, LockKeyhole, RefreshCw, Trash2 } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { PasswordInput } from '@/ui/PasswordInput'
import type { Installation, MyInstallations } from '../contract'
import { changeVaultPassphrase, createVault, forgetAccount, rememberAccount, resetVault, unlockVault, type Account } from '../deploy/connections'
import { MIN_PASSPHRASE } from '../deploy/vault'
import { ConnectNew, ForgetTokenDialog, Permissions, TokenBadge, accountStatus, until } from './Accounts'
import { useConnections, useVault } from './Connect'
import { addressOf } from './Home'
import { AccountUsage } from './Usage'

// /app/akun: the member's Cloudflare accounts (the ones their apps run in, and any other a token here reaches), the
// token of each, and the token vault that carries API tokens to their other devices. `?id=<account>`: its usage.

const message = (reason: unknown, fallback: string) => reason instanceof Error ? reason.message : fallback

function PassphraseForm({ label, confirm, busyLabel, onSubmit, onCancel }: { label: string; confirm: boolean; busyLabel: string; onSubmit: (passphrase: string) => Promise<void>; onCancel?: () => void }) {
  const [passphrase, setPassphrase] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const short = confirm && passphrase.length > 0 && passphrase.length < MIN_PASSPHRASE
  const mismatch = confirm && again.length > 0 && passphrase !== again
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (confirm && passphrase.length < MIN_PASSPHRASE) return setError(`Sandi minimal ${MIN_PASSPHRASE} karakter.`)
    if (confirm && passphrase !== again) return setError('Kedua sandi tidak sama.')
    setBusy(true)
    setError('')
    try { await onSubmit(passphrase) } catch (reason) { setError(message(reason, 'Gagal. Coba lagi.')) } finally { setBusy(false) }
  }
  return <form className="space-y-3" onSubmit={submit}>
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor="vault-passphrase">Sandi sinkronisasi</Label>
          {confirm && <span className={`text-xs tabular-nums ${passphrase.length >= MIN_PASSPHRASE ? 'text-primary' : 'text-muted-foreground'}`}>{passphrase.length}/{MIN_PASSPHRASE} karakter</span>}
        </div>
        <PasswordInput id="vault-passphrase" autoComplete={confirm ? 'new-password' : 'current-password'} minLength={confirm ? MIN_PASSPHRASE : 1} required aria-invalid={short || undefined} value={passphrase} onChange={event => setPassphrase(event.target.value)} />
      </div>
      {confirm && <div className="space-y-1.5">
        <Label htmlFor="vault-passphrase-again">Ulangi sandi</Label>
        <PasswordInput id="vault-passphrase-again" autoComplete="new-password" required aria-invalid={mismatch || undefined} value={again} onChange={event => setAgain(event.target.value)} />
        {mismatch && <p className="text-xs text-destructive">Kedua sandi belum sama.</p>}
      </div>}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || short || mismatch}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}{busy ? busyLabel : label}</Button>
      {onCancel && <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Batal</Button>}
    </div>
  </form>
}

const VAULT_ABOUT = 'Token dienkripsi di browser ini dengan sandi sinkronisasi sebelum dikirim, jadi Websiap pun tidak bisa membacanya. Di perangkat lain, cukup masukkan sandi itu sekali setelah masuk. Login Cloudflare (satu jam) tidak ikut disinkronkan.'

/** Making the vault, from an account's "Pakai juga di perangkat lain": that account's token goes in first. */
function CreateVault({ accountId, onDone }: { accountId: string; onDone: () => void }) {
  return <div className="space-y-3 rounded-md border bg-muted/40 p-3">
    <p className="text-sm text-muted-foreground">{VAULT_ABOUT}</p>
    <p className="text-sm">Buat sandi sinkronisasi, minimal {MIN_PASSPHRASE} karakter. <strong>Sandi ini tidak bisa dipulihkan</strong>: bila lupa, sinkronisasi dimatikan dan token dihubungkan lagi.</p>
    <PassphraseForm label="Aktifkan sinkronisasi" busyLabel="Mengaktifkan…" confirm onCancel={onDone} onSubmit={async passphrase => {
      await createVault(passphrase)
      rememberAccount(accountId, true)
      onDone()
    }} />
  </div>
}

/** The vault once the member has one: unlock it on this device, or change its passphrase or delete it. Not shown
 *  before they make one: tokens stay in this tab by default. */
function VaultPanel({ remembered, top }: { remembered: number; top: boolean }) {
  const vault = useVault()
  const [changing, setChanging] = useState(false)
  const [resetting, setResetting] = useState(false)
  const reset = async () => {
    try { await resetVault() } catch (reason) { setResetting(false); throw reason }
    setResetting(false)
  }
  // Locked (a new device) above the accounts, where the member looks first; open, below them; none shows a brief intro below.
  if (vault.state === 'loading' || (vault.state === 'open') === top || (vault.state === 'none' && top)) return null
  if (vault.state === 'none') return <section className="space-y-1.5 rounded-lg border border-dashed bg-muted/20 p-4">
    <h2 className="flex items-center gap-2 text-sm font-medium"><RefreshCw className="size-4 text-muted-foreground" />Sinkronisasi token antar perangkat</h2>
    <p className="text-sm text-muted-foreground">{VAULT_ABOUT} Aktifkan dari tombol <strong>Pakai juga di perangkat lain</strong> pada akun yang terhubung dengan API token.</p>
  </section>
  return <section className="space-y-4 rounded-lg border p-4">
    <div className="space-y-1">
      <h2 className="flex items-center gap-2 font-medium"><RefreshCw className="size-4" />Sinkronisasi token</h2>
      {vault.state === 'open' && <p className="text-sm text-muted-foreground">Aktif di perangkat ini sampai Anda keluar. {remembered} token disinkronkan.</p>}
    </div>
    {vault.error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{vault.error}</AlertDescription></Alert>}
    {vault.state === 'locked' ? <>
        <p className="text-sm">Masukkan sandi sinkronisasi untuk memakai token dari perangkat Anda yang lain di perangkat ini.</p>
        <PassphraseForm label="Buka" busyLabel="Membuka…" confirm={false} onSubmit={unlockVault} />
        <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground" onClick={() => setResetting(true)}>Lupa sandi sinkronisasi?</Button>
      </>
      : vault.state === 'open' ? changing
        ? <PassphraseForm label="Simpan sandi baru" busyLabel="Menyimpan…" confirm onCancel={() => setChanging(false)} onSubmit={async passphrase => { await changeVaultPassphrase(passphrase); setChanging(false) }} />
        : <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setChanging(true)}><KeyRound />Ganti sandi sinkronisasi</Button>
          <Button size="sm" variant="ghost" onClick={() => setResetting(true)}><Trash2 />Matikan sinkronisasi</Button>
        </div>
      : <p className="text-sm text-muted-foreground">Token di tab ini tetap bisa dipakai. Muat ulang halaman untuk mencoba lagi.</p>}

    <AlertDialog open={resetting} onOpenChange={setResetting}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Matikan sinkronisasi token?</AlertDialogTitle>
          <AlertDialogDescription>Token yang disinkronkan dihapus dari Websiap dan tidak muncul lagi di perangkat lain. Token di tab ini tetap bisa dipakai sampai tab ditutup. Aplikasi Anda di Cloudflare tidak terpengaruh.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={event => { event.preventDefault(); void reset() }}>Matikan sinkronisasi</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}

function AccountRow({ account, apps }: { account: Account; apps: Installation[] }) {
  const status = accountStatus(useConnections(), account.id)
  const vault = useVault()
  const [connecting, setConnecting] = useState(false)
  const [creating, setCreating] = useState(false)
  const [forgetting, setForgetting] = useState(false)
  const connection = status.connection
  return <li className="space-y-3 rounded-lg border p-4">
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex-1 font-medium">{account.name}</span>
      <TokenBadge status={status} />
    </div>
    {connection && <p className="text-xs text-muted-foreground">{until(connection, vault.state === 'open')}{connection.accounts.length > 1 ? ` · token yang sama untuk ${connection.accounts.length} akun` : ''}</p>}
    <Permissions can={status.can} />
    {apps.length > 0 && <p className="text-sm text-muted-foreground">Aplikasi: {apps.map((app, index) => <span key={app.id}>{index > 0 && ', '}<Link className="underline-offset-4 hover:underline" to={`/app?view=${app.id}`}>{addressOf(app)}</Link></span>)}</p>}
    <div className="flex flex-wrap gap-2">
      {status.active && <Button size="sm" asChild><Link to={`/app/akun?id=${account.id}`}><BarChart3 />Lihat pemakaian</Link></Button>}
      {!connecting && <Button size="sm" variant={status.active ? 'outline' : 'default'} onClick={() => setConnecting(true)}><KeyRound />{connection ? 'Ganti token' : 'Hubungkan'}</Button>}
      {connection?.via === 'token' && vault.state === 'open' && <Button size="sm" variant="outline" onClick={() => rememberAccount(account.id, !connection.remember)}>
        <RefreshCw />{connection.remember ? 'Hanya di perangkat ini' : 'Pakai juga di perangkat lain'}</Button>}
      {connection?.via === 'token' && vault.state === 'none' && !creating && <Button size="sm" variant="outline" onClick={() => setCreating(true)}><RefreshCw />Pakai juga di perangkat lain</Button>}
      {connection && <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => setForgetting(true)}><Trash2 />Lupakan token</Button>}
    </div>
    {creating && vault.state === 'none' && <CreateVault accountId={account.id} onDone={() => setCreating(false)} />}
    {connecting && <ConnectNew onDone={() => setConnecting(false)} onCancel={() => setConnecting(false)} />}
    <ForgetTokenDialog open={forgetting} onOpenChange={setForgetting} accountName={account.name} connection={connection} onConfirm={() => { forgetAccount(account.id); setForgetting(false) }} />
  </li>
}

function AccountsSkeleton() {
  return <ul className="space-y-3">
    {Array.from({ length: 2 }, (_, index) => <li key={index} className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2"><Skeleton className="h-5 w-40" /><Skeleton className="h-5 w-24 rounded-full" /></div>
      <Skeleton className="h-3 w-52" />
      <div className="flex flex-wrap gap-1.5"><Skeleton className="h-5 w-28 rounded-full" /><Skeleton className="h-5 w-24 rounded-full" /><Skeleton className="h-5 w-20 rounded-full" /></div>
      <div className="flex gap-2"><Skeleton className="h-8 w-32 rounded-md" /><Skeleton className="h-8 w-24 rounded-md" /></div>
    </li>)}
  </ul>
}

export default function AccountsPage() {
  const installations = useQuery<MyInstallations>({ queryKey: ['/api/installations'] })
  const list = useConnections()
  const [adding, setAdding] = useState(false)
  const apps = installations.data?.installations ?? []
  // Accounts the member's apps run in, then the ones a token here reaches but no app uses yet (the installer can).
  const accounts = [...apps.map(app => ({ id: app.account_id, name: app.account_name })), ...list.flatMap(entry => entry.accounts)]
    .filter((account, index, all) => all.findIndex(other => other.id === account.id) === index)
  const remembered = list.filter(entry => entry.remember).length
  const [params] = useSearchParams()
  const viewed = params.get('id')
  if (viewed) {
    const account = accounts.find(entry => entry.id === viewed)
    return <div className="max-w-4xl space-y-6">
      <Button variant="ghost" size="sm" className="-ml-2 min-h-11" asChild><Link to="/app/akun"><ArrowLeft />Semua akun</Link></Button>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{account?.name ?? 'Akun Cloudflare'}</h1>
        <p className="text-muted-foreground">Pemakaian sumber daya akun ini.</p>
      </header>
      {installations.isPending ? <AccountsSkeleton /> : account ? <AccountUsage accountId={account.id} />
        : <Alert><CircleAlert /><AlertDescription>Akun ini tidak ada di daftar Anda. <Link className="underline" to="/app/akun">Kembali ke daftar akun</Link>.</AlertDescription></Alert>}
    </div>
  }
  return <div className="max-w-3xl space-y-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Akun Cloudflare</h1>
      <p className="text-muted-foreground">Satu token per akun. Token dipakai dari browser Anda untuk memasang dan mengelola aplikasi.</p>
    </header>
    <VaultPanel remembered={remembered} top />
    {installations.error && <Alert variant="destructive"><CircleAlert /><AlertDescription>{installations.error.message}</AlertDescription></Alert>}
    {installations.isPending ? <AccountsSkeleton /> : <ul className="space-y-3">
      {accounts.map(account => <AccountRow key={account.id} account={account} apps={apps.filter(app => app.account_id === account.id)} />)}
    </ul>}
    {adding ? <div className="rounded-lg border p-4"><ConnectNew onDone={() => setAdding(false)} onCancel={() => setAdding(false)} /></div>
      : <Button variant="outline" onClick={() => setAdding(true)}><KeyRound />{accounts.length ? 'Hubungkan akun lain' : 'Hubungkan akun Cloudflare'}</Button>}
    <VaultPanel remembered={remembered} top={false} />
  </div>
}

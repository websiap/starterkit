/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArrowLeft, BarChart3, CircleAlert, KeyRound, Loader2, LockKeyhole, Trash2 } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import type { Installation, MyInstallations } from '../contract'
import { changeVaultPassphrase, createVault, forgetAccount, rememberAccount, resetVault, unlockVault, type Account } from '../deploy/connections'
import { MIN_PASSPHRASE } from '../deploy/vault'
import { ConnectNew, Permissions, TokenBadge, accountStatus, until } from './Accounts'
import { useConnections, useVault } from './Connect'
import { addressOf } from './Home'
import { AccountUsage } from './Usage'

// /app/akun: the member's Cloudflare accounts (the ones their apps run in, and any other a token here reaches), the
// token of each, and the token vault that carries API tokens to their other devices. `?id=<account>`: its usage.

const message = (reason: unknown, fallback: string) => reason instanceof Error ? reason.message : fallback

function PassphraseForm({ label, confirm, busyLabel, onSubmit }: { label: string; confirm: boolean; busyLabel: string; onSubmit: (passphrase: string) => Promise<void> }) {
  const [passphrase, setPassphrase] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (confirm && passphrase !== again) return setError('Kedua sandi tidak sama.')
    setBusy(true)
    setError('')
    try { await onSubmit(passphrase) } catch (reason) { setError(message(reason, 'Gagal. Coba lagi.')) } finally { setBusy(false) }
  }
  return <form className="space-y-3" onSubmit={submit}>
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="vault-passphrase">Sandi brankas</Label>
        <Input id="vault-passphrase" type="password" autoComplete={confirm ? 'new-password' : 'current-password'} minLength={confirm ? MIN_PASSPHRASE : 1} required value={passphrase} onChange={event => setPassphrase(event.target.value)} />
      </div>
      {confirm && <div className="space-y-1.5">
        <Label htmlFor="vault-passphrase-again">Ulangi sandi</Label>
        <Input id="vault-passphrase-again" type="password" autoComplete="new-password" required value={again} onChange={event => setAgain(event.target.value)} />
      </div>}
    </div>
    <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}{busy ? busyLabel : label}</Button>
  </form>
}

const VAULT_ABOUT = 'API token di brankas dienkripsi di browser ini dengan sandi brankas, lalu disimpan di installer. Installer tidak bisa membukanya. Di perangkat lain, cukup masukkan sandi brankas sekali setelah masuk. Token OAuth (satu jam) tidak disimpan.'

/** Making the vault, from an account's "Simpan di brankas": that account's token goes in first. */
function CreateVault({ accountId, onDone }: { accountId: string; onDone: () => void }) {
  return <div className="space-y-3 rounded-md border bg-muted/40 p-3">
    <p className="text-sm text-muted-foreground">{VAULT_ABOUT}</p>
    <p className="text-sm">Buat sandi brankas, minimal {MIN_PASSPHRASE} karakter. <strong>Sandi ini tidak bisa dipulihkan</strong>: bila lupa, brankas dihapus dan token dihubungkan lagi.</p>
    <PassphraseForm label="Buat brankas dan simpan token" busyLabel="Membuat brankas…" confirm onSubmit={async passphrase => {
      await createVault(passphrase)
      rememberAccount(accountId, true)
      onDone()
    }} />
    <Button size="sm" variant="ghost" onClick={onDone}>Batal</Button>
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
  // Locked (a new device) above the accounts, where the member looks first; open, below them.
  if (vault.state === 'loading' || vault.state === 'none' || (vault.state === 'open') === top) return null
  return <section className="space-y-4 rounded-lg border p-4">
    <div className="space-y-1">
      <h2 className="flex items-center gap-2 font-medium"><Archive className="size-4" />Brankas token</h2>
      {vault.state === 'open' && <p className="text-sm text-muted-foreground">Terbuka di perangkat ini sampai Anda keluar. Berisi {remembered} token.</p>}
    </div>
    {vault.error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{vault.error}</AlertDescription></Alert>}
    {vault.state === 'locked' ? <>
        <p className="text-sm">Brankas Anda terkunci di perangkat ini. Masukkan sandi brankas untuk memakai token di dalamnya.</p>
        <PassphraseForm label="Buka brankas" busyLabel="Membuka…" confirm={false} onSubmit={unlockVault} />
        <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground" onClick={() => setResetting(true)}>Lupa sandi brankas?</Button>
      </>
      : vault.state === 'open' ? changing
        ? <PassphraseForm label="Simpan sandi baru" busyLabel="Menyimpan…" confirm onSubmit={async passphrase => { await changeVaultPassphrase(passphrase); setChanging(false) }} />
        : <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setChanging(true)}><KeyRound />Ganti sandi brankas</Button>
          <Button size="sm" variant="ghost" onClick={() => setResetting(true)}><Trash2 />Hapus brankas</Button>
        </div>
      : <p className="text-sm text-muted-foreground">Token di tab ini tetap bisa dipakai. Muat ulang halaman untuk mencoba lagi.</p>}

    <AlertDialog open={resetting} onOpenChange={setResetting}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus brankas token?</AlertDialogTitle>
          <AlertDialogDescription>Semua token di brankas dihapus dari installer dan tidak bisa dibuka lagi di perangkat mana pun. Token di tab ini tetap bisa dipakai sampai tab ditutup. Aplikasi Anda di Cloudflare tidak terpengaruh.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={event => { event.preventDefault(); void reset() }}>Hapus brankas</AlertDialogAction>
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
        <Archive />{connection.remember ? 'Keluarkan dari brankas' : 'Simpan di brankas'}</Button>}
      {connection?.via === 'token' && vault.state === 'none' && !creating && <Button size="sm" variant="outline" onClick={() => setCreating(true)}><Archive />Simpan di brankas</Button>}
      {connection && <Button size="sm" variant="ghost" onClick={() => forgetAccount(account.id)}><Trash2 />Lupakan token</Button>}
    </div>
    {creating && vault.state === 'none' && <CreateVault accountId={account.id} onDone={() => setCreating(false)} />}
    {connecting && <ConnectNew onDone={() => setConnecting(false)} />}
  </li>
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
      <Button variant="link" size="sm" className="h-auto p-0" asChild><Link to="/app/akun"><ArrowLeft />Semua akun</Link></Button>
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">{account?.name ?? 'Akun Cloudflare'}</h1>
        <p className="text-muted-foreground">Pemakaian sumber daya akun ini.</p>
      </header>
      {installations.isPending ? <Loader2 className="animate-spin" /> : account ? <AccountUsage accountId={account.id} />
        : <Alert><CircleAlert /><AlertDescription>Akun ini tidak ada di daftar Anda. <Link className="underline" to="/app/akun">Kembali ke daftar akun</Link>.</AlertDescription></Alert>}
    </div>
  }
  return <div className="max-w-3xl space-y-6">
    <header className="space-y-1">
      <h1 className="text-3xl font-semibold tracking-tight">Akun Cloudflare</h1>
      <p className="text-muted-foreground">Satu token per akun. Token dipakai dari browser Anda untuk memasang dan mengelola aplikasi.</p>
    </header>
    <VaultPanel remembered={remembered} top />
    {installations.error && <Alert variant="destructive"><CircleAlert /><AlertDescription>{installations.error.message}</AlertDescription></Alert>}
    {installations.isPending ? <Loader2 className="animate-spin" /> : <ul className="space-y-3">
      {accounts.map(account => <AccountRow key={account.id} account={account} apps={apps.filter(app => app.account_id === account.id)} />)}
    </ul>}
    {adding ? <div className="rounded-lg border p-4"><ConnectNew onDone={() => setAdding(false)} /></div>
      : <Button variant="outline" onClick={() => setAdding(true)}><KeyRound />{accounts.length ? 'Hubungkan akun lain' : 'Hubungkan akun Cloudflare'}</Button>}
    <VaultPanel remembered={remembered} top={false} />
  </div>
}

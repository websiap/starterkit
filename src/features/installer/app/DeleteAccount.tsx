/** @jsxImportSource react */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, Loader2, LogIn, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { PasswordInput } from '@/ui/PasswordInput'
import { send } from '@/ui/shared'
import { CLOUDFLARE_GRANTS, CLOUDFLARE_TOKENS, DELETE_WORD, type Catalog, type DeletedAccount, type OwnAccount } from '../contract'
import { forgetMember, isActive } from '../deploy/connections'
import { useConnections } from './Connect'

// /app/profile?hapus=1 (docs/installer/website/SPEC.md §3.7): what goes, what stays, then the confirmation.

export const DELETE_PATH = '/app/profile?hapus=1'
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a className="underline underline-offset-4" href={href} target="_blank" rel="noreferrer">{children}</a>

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
    <CardContent className="space-y-3 text-sm wrap-anywhere">{children}</CardContent></Card>
}

function Confirm({ account, onStale }: { account: OwnAccount; onStale: () => void }) {
  const permissions = useConnections().filter(entry => entry.via === 'oauth' && isActive(entry)).map(entry => entry.token)
  const [word, setWord] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      // Not `request`: it refetches every list after a write, and there is no session left to do that with.
      const response = await send('/api/installer/account/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: account.id, word: word.trim().toUpperCase(), password: account.confirm === 'password' ? password : undefined, permissions }),
      })
      const body = await response.json().catch(() => ({})) as Partial<DeletedAccount> & { error?: string }
      if (response.status === 403) onStale() // more than ten minutes passed: the page now offers the Google sign-in
      if (!response.ok) throw new Error(body.error ?? 'Permintaan gagal. Coba lagi.')
      forgetMember(String(account.id))
      location.assign(`/akun-dihapus?${new URLSearchParams({ izin: body.withdrawn ?? 'none' })}`)
    } catch (reason) {
      setError((reason as Error).message)
      setBusy(false)
    }
  }
  return <form className="space-y-4" onSubmit={event => void submit(event)}><fieldset className="space-y-4" disabled={busy}>
    {account.confirm === 'password' && <div className="space-y-2">
      <Label htmlFor="delete-password">Kata sandi WebSIAP Anda</Label>
      <PasswordInput id="delete-password" autoComplete="current-password" required maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
    </div>}
    <div className="space-y-2">
      <Label htmlFor="delete-word">Ketik {DELETE_WORD} untuk melanjutkan</Label>
      <Input id="delete-word" className="max-w-xs" required autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={word} onChange={event => setWord(event.target.value)} />
    </div>
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="destructive" className="min-h-11" disabled={word.trim().toUpperCase() !== DELETE_WORD}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}Hapus akun saya</Button>
      <Button asChild variant="ghost" className="min-h-11"><Link to="/app/profile">Batal</Link></Button>
    </div>
  </fieldset></form>
}

export default function DeleteAccount() {
  const [params] = useSearchParams()
  const query = useQuery<OwnAccount>({ queryKey: ['/api/installer/account'], gcTime: 0 })
  const catalog = useQuery<Catalog>({ queryKey: ['/api/releases'] })
  const account = query.data
  const titleOf = (usecase: string) => catalog.data?.releases.find(entry => entry.usecase === usecase)?.title ?? usecase
  const expected = params.get('akun')
  return <div className="max-w-2xl space-y-5">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hapus akun saya</h1>
      <p className="text-muted-foreground">Yang dihapus hanya akun WebSIAP Anda. Aplikasi yang sudah terpasang tetap berjalan.</p>
    </header>
    {query.isPending && <Skeleton className="h-64 rounded-xl" />}
    {query.isError && <div className="space-y-3">
      <Alert variant="destructive"><CircleAlert /><AlertDescription>{query.error.message}</AlertDescription></Alert>
      <Button variant="outline" onClick={() => void query.refetch()}>Coba lagi</Button>
    </div>}
    {account && <>
      {expected && expected !== String(account.id) && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>Anda sekarang masuk dengan akun yang berbeda dari sebelumnya. Periksa nama akun di bawah.</AlertDescription></Alert>}
      <Part title="Yang dihapus sekarang juga">
        <ul className="list-disc space-y-1 pl-5">
          <li>Akun <strong>{account.name}</strong>{account.login !== account.name && <> ({account.login})</>}, dan masuknya di semua perangkat.</li>
          <li>{account.apps.length ? `Daftar ${account.apps.length} aplikasi yang Anda pasang. WebSIAP tidak lagi memberi tahu kalau ada pembaruan.` : 'Daftar aplikasi yang Anda pasang. Sekarang masih kosong.'}</li>
          {account.vault && <li>Izin Cloudflare yang Anda simpan untuk dipakai di perangkat lain.</li>}
          <li>Sambungan MCP, kalau pernah Anda buat.</li>
        </ul>
        <p>Akun yang sudah dihapus tidak bisa dikembalikan. Kalau nanti mendaftar lagi, akunnya mulai dari kosong.</p>
      </Part>
      <Part title="Yang tetap ada">
        {account.apps.length > 0 && <>
          <p>Aplikasi ini beserta isinya, karena ada di akun Cloudflare Anda:</p>
          <ul className="list-disc space-y-1 pl-5">{account.apps.map(app => <li key={app.host}>{titleOf(app.usecase)}, di {app.host}</li>)}</ul>
          <p>Mau dihapus juga? Lakukan dulu di <Link className="underline underline-offset-4" to="/app">Aplikasi saya</Link>: tekan Kelola, lalu Penghapusan aplikasi.</p>
        </>}
        <p>Salinan data akun ini di cadangan kami. Cloudflare menyimpan riwayat database WebSIAP selama 30 hari. {account.backupDays
          ? `Cadangan yang kami unduh disimpan paling lama ${account.backupDays} hari.` : 'Lama simpan cadangan yang kami unduh belum ditentukan.'}</p>
      </Part>
      <Part title="Izin WebSIAP di Cloudflare">
        <ul className="list-disc space-y-1 pl-5">
          <li>Izin yang Anda setujui di halaman Cloudflare dan masih aktif di tab ini: kami minta Cloudflare mencabutnya. Izin dari tab atau perangkat lain berakhir sendiri setelah sekitar satu jam, atau <Out href={CLOUDFLARE_GRANTS}>cabut sekarang di Cloudflare</Out>.</li>
          <li>API token yang Anda buat sendiri tidak bisa kami hapus. Buka <Out href={CLOUDFLARE_TOKENS}>API Tokens di Cloudflare</Out>, lalu hapus yang bernama Websiap.</li>
        </ul>
      </Part>
      <Part title="Konfirmasi">
        {account.lastAdmin ? <p role="alert">Anda satu-satunya admin yang aktif, jadi akun ini belum bisa dihapus. Jadikan orang lain admin dulu.</p>
          : account.confirm === 'google' ? <>
            <p>Untuk memastikan ini Anda, masuk sekali lagi dengan akun Google yang sama. Setelah itu Anda kembali ke halaman ini.</p>
            <Button asChild className="h-auto min-h-11 whitespace-normal"><a href={`/api/auth/google/start?next=${encodeURIComponent(`${DELETE_PATH}&akun=${account.id}`)}`}><LogIn />Masuk lagi dengan Google</a></Button>
          </> : <Confirm account={account} onStale={() => void query.refetch()} />}
      </Part>
    </>}
  </div>
}

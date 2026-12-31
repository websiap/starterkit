/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Copy, Pencil, UserMinus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import { createUserCommand, parseGrantAccount, type Grant, type ServerAccess } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { formatDateTime } from './format'

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Tidak bisa menyalin. Salin perintah secara manual.')
    }
  }
  return <div className="flex flex-col gap-2 rounded-md bg-muted p-2.5 sm:flex-row sm:items-center">
    <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs select-all break-all">{command}</code>
    <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => void copy()}>
      {copied ? <Check /> : <Copy />}{copied ? 'Tersalin' : 'Salin'}
    </Button>
  </div>
}

type AccountDialogProps = {
  title: string
  description: string
  submitLabel: string
  initialAccount?: string
  serverOnline: boolean
  agentSupportsLinuxUser: boolean
  onClose: () => void
  onSubmit: (payload: { mode: 'account'; linux_user: string } | { mode: 'root' }) => Promise<void>
}

function AccountDialog({
  title, description, submitLabel, initialAccount, serverOnline, agentSupportsLinuxUser, onClose, onSubmit,
}: AccountDialogProps) {
  const [mode, setMode] = useState<'account' | 'root'>(initialAccount === 'root' ? 'root' : 'account')
  const [linuxUser, setLinuxUser] = useState(initialAccount && initialAccount !== 'root' ? initialAccount : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const trimmed = linuxUser.trim()
  const unchanged = initialAccount !== undefined && ((mode === 'root' && initialAccount === 'root') || (mode === 'account' && trimmed === initialAccount))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    const payload = mode === 'root' ? { mode: 'root' as const } : { mode: 'account' as const, linux_user: trimmed }
    const check = parseGrantAccount(payload)
    if (!check.ok) { setError(check.error); return }
    setBusy(true)
    try {
      await onSubmit(payload)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Gagal menyimpan akses.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5">
          <label className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-3', mode === 'account' && 'border-primary bg-muted/40')}>
            <input type="radio" name="account-mode" checked={mode === 'account'} onChange={() => { setMode('account'); setError('') }} className="mt-1" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">Akun Linux biasa (disarankan)</p>
              <p className="text-xs text-muted-foreground">Memakai akun yang sudah ada di server, tanpa hak root penuh. Aplikasi tidak membuat atau menghapus akun di server.</p>
            </div>
          </label>
          {mode === 'account' && <div className="space-y-2 pl-1">
            <Label htmlFor="linux-user-input">Nama akun Linux</Label>
            <Input id="linux-user-input" value={linuxUser} onChange={(event) => { setLinuxUser(event.target.value); setError('') }}
              placeholder="mis. deploy" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
            <p className="text-xs text-muted-foreground">Belum punya akun? Buat dulu di server (tanpa kata sandi login, Debian/Ubuntu dan RHEL/Rocky/Alma/Fedora):</p>
            <CopyCommand command={createUserCommand(trimmed)} />
            {serverOnline && !agentSupportsLinuxUser && <Alert className="border-amber-500/50 text-amber-800 dark:text-amber-300 [&>svg]:text-amber-600">
              <AlertTriangle />
              <AlertDescription className="text-amber-800 dark:text-amber-300">Agent di server ini belum mendukung akun Linux biasa. Perbarui agent dulu agar member bisa membuka terminal.</AlertDescription>
            </Alert>}
          </div>}
          <label className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-3', mode === 'root' && 'border-destructive bg-destructive/5')}>
            <input type="radio" name="account-mode" checked={mode === 'root'} onChange={() => { setMode('root'); setError('') }} className="mt-1" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">Akses root (akses penuh)</p>
              <p className="text-xs text-muted-foreground">Bisa membaca, mengubah, dan menghapus semua file serta memasang program di server.</p>
            </div>
          </label>
          {mode === 'root' && <Alert variant="destructive">
            <AlertTriangle />
            <AlertDescription>Pilih root hanya jika member benar-benar perlu kendali penuh atas server ini.</AlertDescription>
          </Alert>}
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
          <Button type="submit" variant={mode === 'root' ? 'destructive' : 'default'} disabled={busy || unchanged}>
            {busy ? 'Menyimpan…' : mode === 'root' ? `${submitLabel} root` : submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** Admins only: which members may open terminals on this server, as which Linux account, and who changed it. */
export function AccessPanel({
  serverId, serverName, serverOnline, agentSupportsLinuxUser,
}: { serverId: number; serverName: string; serverOnline: boolean; agentSupportsLinuxUser: boolean }) {
  const queryClient = useQueryClient()
  const { data, error } = useQuery<ServerAccess>({ queryKey: [`/api/admin/servers/${serverId}/access`] })
  const [search, setSearch] = useState('')
  const members = useQuery<ListPage<AuthUser>>({
    queryKey: [`/api/admin/users?${new URLSearchParams({ role: 'member', status: 'active', size: '20', ...(search.trim() ? { q: search.trim() } : {}) })}`],
  })
  const [granting, setGranting] = useState<AuthUser | null>(null)
  const [editing, setEditing] = useState<Grant | null>(null)
  const [revoking, setRevoking] = useState<Grant | null>(null)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat akses…</p>
  const granted = new Set(data.grants.map((entry) => entry.user_id))
  const candidates = members.data?.items.filter((user) => !granted.has(user.id)) ?? []
  const refresh = () => queryClient.invalidateQueries({ queryKey: [`/api/admin/servers/${serverId}/access`] })

  async function give(user: AuthUser, payload: { mode: 'account'; linux_user: string } | { mode: 'root' }) {
    const result = await request<{ linux_user: string }>(`/api/admin/servers/${serverId}/access`, 'POST', { user_id: user.id, ...payload })
    await refresh()
    toast.success(`${user.display_name || user.username} sekarang punya akses ke ${serverName} (akun ${result.linux_user}).`)
  }
  async function change(entry: Grant, payload: { mode: 'account'; linux_user: string } | { mode: 'root' }) {
    const result = await request<{ linux_user: string; closed: number }>(`/api/admin/servers/${serverId}/access/${entry.user_id}`, 'PATCH', payload)
    await refresh()
    toast.success(result.closed
      ? `Akun ${entry.user_name} diubah ke ${result.linux_user} dan ${result.closed} sesi ditutup.`
      : `Akun ${entry.user_name} diubah ke ${result.linux_user}.`)
  }
  async function take(entry: Grant) {
    const result = await request<{ closed: number }>(`/api/admin/servers/${serverId}/access/${entry.user_id}`, 'DELETE')
    await refresh()
    toast.success(result.closed ? `Akses dicabut dan ${result.closed} sesi ditutup.` : 'Akses dicabut.')
  }

  return <div className="space-y-6">
    <Alert><AlertDescription className="space-y-1.5">
      <p>Admin selalu masuk sebagai <strong>root</strong> di semua server. Untuk member, pilih <strong>akun Linux biasa</strong> yang sudah ada di {serverName} (disarankan), atau pilih <strong>root</strong> bila memang perlu.</p>
      <p>Aplikasi tidak pernah membuat, mengubah, atau menghapus akun Linux di server. Akun biasa tetap bisa membaca file yang terbuka untuk semua pengguna. Mencabut akses langsung menutup sesi terminal, tetapi tidak menghapus kunci SSH, cron job, atau program latar belakang milik akun tersebut.</p>
    </AlertDescription></Alert>
    <section className="space-y-2">
      <h3 className="font-medium">Membuat akun Linux biasa</h3>
      <p className="text-sm text-muted-foreground">Jalankan di server untuk membuat akun tanpa kata sandi login (berfungsi di Debian/Ubuntu dan RHEL/Rocky/Alma/Fedora):</p>
      <CopyCommand command={createUserCommand()} />
    </section>
    <section className="space-y-2">
      <h3 className="font-medium">Member dengan akses</h3>
      {data.grants.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada member yang diberi akses.</p>
        : <ul className="divide-y rounded-md border">{data.grants.map((entry) => <li key={entry.user_id} className="space-y-2 px-3 py-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{entry.user_name}</span>
                <Badge variant={entry.linux_user === 'root' ? 'destructive' : 'secondary'} className="font-mono text-xs">{entry.linux_user}</Badge>
              </div>
              <p className="text-muted-foreground">Diberi {entry.granted_by ? `oleh ${entry.granted_by} ` : ''}{formatDateTime(entry.created_at)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(entry)}><Pencil />Ubah akun</Button>
              <Button size="sm" variant="outline" onClick={() => setRevoking(entry)}><UserMinus />Cabut</Button>
            </div>
          </div>
          {entry.linux_user !== 'root' && (entry.privileged_groups && entry.privileged_groups.length > 0
            ? <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>Peringatan: akun ini anggota grup <strong className="font-mono">{entry.privileged_groups.join(', ')}</strong> sehingga mudah naik menjadi root. Aturan sudoers khusus tidak bisa diperiksa otomatis.</span>
              </p>
            : <p className="text-xs text-muted-foreground">
                {entry.privileged_groups === null
                  ? 'Grup istimewa (sudo, wheel, admin, docker, lxd, dll.) akan diperiksa saat sesi dibuka. Aturan sudoers khusus tidak bisa diperiksa otomatis.'
                  : 'Saat sesi terakhir dibuka, tidak ditemukan grup istimewa (sudo, wheel, admin, docker, lxd, dll.). Aturan sudoers khusus tidak bisa diperiksa otomatis.'}
              </p>)}
        </li>)}</ul>}
    </section>
    <section className="space-y-2">
      <h3 className="font-medium">Beri akses</h3>
      <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari member…" aria-label="Cari member" className="max-w-sm" />
      {members.error ? <p className="text-sm text-destructive">{members.error.message}</p>
        : candidates.length === 0 ? <p className="text-sm text-muted-foreground">{members.data ? 'Tidak ada member lain yang cocok.' : 'Memuat member…'}</p>
        : <ul className="divide-y rounded-md border">{candidates.map((user) => <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <span className="text-sm font-medium">{user.display_name || user.username}</span>
          <Button size="sm" variant="outline" onClick={() => setGranting(user)}><UserPlus />Beri akses</Button>
        </li>)}</ul>}
    </section>
    <section className="space-y-2">
      <h3 className="font-medium">Log perubahan akses</h3>
      {data.log.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada perubahan.</p>
        : <ul className="space-y-1 text-sm">{data.log.map((entry) => <li key={entry.id}>
          <span className="text-muted-foreground">{formatDateTime(entry.at)}</span> · {entry.actor_name}{' '}
          {entry.action === 'grant' ? `memberi akses ke ${entry.user_name}` : entry.action === 'change' ? `mengubah akun akses ${entry.user_name} menjadi` : `mencabut akses ${entry.user_name}`}
          {entry.action === 'change' ? <> <span className="font-mono text-xs">{entry.linux_user}</span></> : <> (<span className="font-mono text-xs">{entry.linux_user}</span>)</>}
        </li>)}</ul>}
    </section>
    {granting && <AccountDialog
      title={`Beri akses ke ${granting.display_name || granting.username}`}
      description={`Pilih akun Linux yang akan dipakai di ${serverName}.`}
      submitLabel="Beri akses"
      serverOnline={serverOnline}
      agentSupportsLinuxUser={agentSupportsLinuxUser}
      onClose={() => setGranting(null)}
      onSubmit={(payload) => give(granting, payload)} />}
    {editing && <AccountDialog
      title={`Ubah akun ${editing.user_name}`}
      description="Sesi terminal member ini yang sedang berjalan atau menunggu sambung ulang di server ini langsung ditutup."
      submitLabel="Simpan akun"
      initialAccount={editing.linux_user}
      serverOnline={serverOnline}
      agentSupportsLinuxUser={agentSupportsLinuxUser}
      onClose={() => setEditing(null)}
      onSubmit={(payload) => change(editing, payload)} />}
    <ConfirmDialog open={revoking !== null} onOpenChange={(open) => { if (!open) setRevoking(null) }} destructive confirmLabel="Cabut akses"
      title={`Cabut akses ${revoking?.user_name ?? ''}?`} description="Sesi terminal mereka yang sedang berjalan di server ini langsung ditutup. Kunci SSH, cron job, dan program latar belakang milik akun Linux tersebut tidak ikut dihapus."
      onConfirm={() => revoking && take(revoking)} />
  </div>
}

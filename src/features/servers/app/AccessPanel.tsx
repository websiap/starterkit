/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { UserMinus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import type { Grant, ServerAccess } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { formatDateTime } from './format'

/** Admins only: which members may open root terminals on this server, and who changed it. */
export function AccessPanel({ serverId, serverName }: { serverId: number; serverName: string }) {
  const { data, error } = useQuery<ServerAccess>({ queryKey: [`/api/admin/servers/${serverId}/access`] })
  const [search, setSearch] = useState('')
  const members = useQuery<ListPage<AuthUser>>({
    queryKey: [`/api/admin/users?${new URLSearchParams({ role: 'member', status: 'active', size: '20', ...(search.trim() ? { q: search.trim() } : {}) })}`],
  })
  const [revoking, setRevoking] = useState<Grant | null>(null)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat akses…</p>
  const granted = new Set(data.grants.map((entry) => entry.user_id))
  const candidates = members.data?.items.filter((user) => !granted.has(user.id)) ?? []

  async function give(user: AuthUser) {
    try {
      await request(`/api/admin/servers/${serverId}/access`, 'POST', { user_id: user.id })
      toast.success(`${user.display_name || user.username} sekarang punya akses root ke ${serverName}.`)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal memberi akses.') }
  }
  async function take(entry: Grant) {
    const result = await request<{ closed: number }>(`/api/admin/servers/${serverId}/access/${entry.user_id}`, 'DELETE')
    toast.success(result.closed ? `Akses dicabut dan ${result.closed} sesi ditutup.` : 'Akses dicabut.')
  }

  return <div className="space-y-6">
    <Alert><AlertDescription><p>Admin selalu punya akses ke semua server. Member yang diberi akses di sini bisa membuka terminal <strong>sebagai root</strong> di {serverName}.</p></AlertDescription></Alert>
    <section className="space-y-2">
      <h3 className="font-medium">Member dengan akses</h3>
      {data.grants.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada member yang diberi akses.</p>
        : <ul className="divide-y rounded-md border">{data.grants.map((entry) => <li key={entry.user_id} className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-sm"><span className="font-medium">{entry.user_name}</span> <span className="text-muted-foreground">· diberi {entry.granted_by ? `oleh ${entry.granted_by} ` : ''}{formatDateTime(entry.created_at)}</span></span>
          <Button size="sm" variant="outline" onClick={() => setRevoking(entry)}><UserMinus />Cabut</Button>
        </li>)}</ul>}
    </section>
    <section className="space-y-2">
      <h3 className="font-medium">Beri akses</h3>
      <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari member…" aria-label="Cari member" className="max-w-sm" />
      {members.error ? <p className="text-sm text-destructive">{members.error.message}</p>
        : candidates.length === 0 ? <p className="text-sm text-muted-foreground">{members.data ? 'Tidak ada member lain yang cocok.' : 'Memuat member…'}</p>
        : <ul className="divide-y rounded-md border">{candidates.map((user) => <li key={user.id} className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-sm font-medium">{user.display_name || user.username}</span>
          <Button size="sm" variant="outline" onClick={() => void give(user)}><UserPlus />Beri akses root</Button>
        </li>)}</ul>}
    </section>
    <section className="space-y-2">
      <h3 className="font-medium">Log perubahan akses</h3>
      {data.log.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada perubahan.</p>
        : <ul className="space-y-1 text-sm">{data.log.map((entry) => <li key={entry.id}>
          <span className="text-muted-foreground">{formatDateTime(entry.at)}</span> · {entry.actor_name} {entry.action === 'grant' ? 'memberi akses ke' : 'mencabut akses'} {entry.user_name}
        </li>)}</ul>}
    </section>
    <ConfirmDialog open={revoking !== null} onOpenChange={(open) => { if (!open) setRevoking(null) }} destructive confirmLabel="Cabut akses"
      title={`Cabut akses ${revoking?.user_name ?? ''}?`} description="Sesi terminal mereka yang sedang berjalan di server ini langsung ditutup."
      onConfirm={() => revoking && take(revoking)} />
  </div>
}

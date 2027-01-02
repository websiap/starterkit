/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Play, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  DELETED_HISTORY_MAX,
  DELETED_SERVERS,
  END_LABELS,
  HISTORY_DELETE_RANGES,
  historyDeleteRangeLabel,
  type HistoryDeletePreview,
  type HistoryDeleteRange,
  type HistoryDeleteResult,
  type HistoryDeletionEntry,
  type SessionHistoryEntry,
} from '@/features/servers/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PasswordInput } from '@/ui/PasswordInput'
import { RequestError, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { formatDateTime } from './format'

type ServerScope = number | typeof DELETED_SERVERS
type DeleteTarget = { id: number; user_name?: string; started_at?: string; server_name?: string }

const isReauthError = (failure: unknown) =>
  failure instanceof RequestError && (failure.data as { code?: string } | null)?.code === 'reauth'

const RANGE_OPTIONS: { value: HistoryDeleteRange; label: string }[] = HISTORY_DELETE_RANGES.map((value) => ({
  value,
  label: value === 'all' ? 'Semua sesi yang sudah selesai' : `Lebih dari ${value} hari`,
}))

/** Reuses the existing `srv_reauth` password confirmation (valid 10 minutes). */
function DeleteReauthDialog({ onCancel, onConfirmed }: { onCancel: () => void; onConfirmed: () => Promise<void> }) {
  return <FormDialog title="Konfirmasi kata sandi" submit="Konfirmasi & hapus" busyLabel="Memeriksa…"
    description="Ketik kata sandi Anda lagi untuk menghapus riwayat sesi; konfirmasi berlaku 10 menit."
    onClose={onCancel}
    onSubmit={async (form) => {
      await request('/api/servers/reauth', 'POST', { password: form.get('password') })
      await onConfirmed()
    }}>
    <div className="grid gap-2">
      <Label htmlFor="delete-history-reauth-password">Kata sandi</Label>
      <PasswordInput id="delete-history-reauth-password" name="password" autoComplete="current-password" required autoFocus />
    </div>
  </FormDialog>
}

function PermanentDeleteWarnings() {
  return <div className="space-y-1.5 text-xs text-muted-foreground">
    <p>Baris riwayat dan file rekamannya akan dihapus permanen dan tidak bisa dikembalikan.</p>
    <p>Backup yang pernah diunduh sebelumnya masih menyimpan baris riwayatnya, tetapi tidak menyimpan file rekaman.</p>
    <p>Jika ada rahasia (kata sandi, token, atau kunci) yang sempat terlihat di layar terminal, tetap ganti rahasia tersebut.</p>
  </div>
}

/** Confirmation dialog for deleting one finished session (shared by SessionHistory and PlayerPage). */
export function DeleteSessionDialog({
  serverId,
  target,
  onClose,
  onDeleted,
}: {
  serverId: ServerScope | string
  target: DeleteTarget
  onClose: () => void
  onDeleted?: () => void
}) {
  const queryClient = useQueryClient()
  const [askReauth, setAskReauth] = useState(false)

  async function execute() {
    try {
      await request<HistoryDeleteResult>(`/api/admin/servers/${serverId}/sessions/${target.id}`, 'DELETE')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [`/api/servers/${serverId}/sessions`] }),
        queryClient.invalidateQueries({ queryKey: [`/api/admin/servers/${serverId}/sessions/deletions`] }),
      ])
      toast.success('1 sesi dihapus.')
      onClose()
      onDeleted?.()
    } catch (failure) {
      if (isReauthError(failure)) {
        setAskReauth(true)
        return
      }
      throw failure
    }
  }

  if (askReauth) {
    return <DeleteReauthDialog onCancel={() => { setAskReauth(false); onClose() }} onConfirmed={async () => {
      setAskReauth(false)
      try {
        await execute()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Gagal menghapus sesi.')
        onClose()
      }
    }} />
  }

  const who = target.user_name ? ` milik ${target.user_name}` : ''
  const when = target.started_at ? ` yang dimulai pada ${formatDateTime(target.started_at)}` : ''

  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} destructive confirmLabel="Hapus sesi"
    title={`Hapus 1 sesi #${target.id}?`}
    description={`Anda akan menghapus 1 sesi${who}${when}${target.server_name ? ` di ${target.server_name}` : ''}.`}
    onConfirm={execute}>
    <PermanentDeleteWarnings />
  </ConfirmDialog>
}

function BulkDeleteDialog({
  serverId,
  deletedScope,
  onClose,
}: {
  serverId: ServerScope
  deletedScope: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [range, setRange] = useState<HistoryDeleteRange>(30)
  const [busy, setBusy] = useState(false)
  const [askReauth, setAskReauth] = useState(false)
  const preview = useQuery<HistoryDeletePreview>({
    queryKey: [`/api/admin/servers/${serverId}/sessions/delete?range=${range}`],
    staleTime: 0,
    gcTime: 0,
  })

  async function execute() {
    setBusy(true)
    try {
      const result = await request<HistoryDeleteResult>(`/api/admin/servers/${serverId}/sessions/delete`, 'POST', { range })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [`/api/servers/${serverId}/sessions`] }),
        queryClient.invalidateQueries({ queryKey: [`/api/admin/servers/${serverId}/sessions/deletions`] }),
      ])
      if (result.deleted === 0) {
        toast.info(result.skipped > 0
          ? `Tidak ada sesi yang dihapus. ${result.skipped.toLocaleString('id-ID')} sesi aktif dilewati.`
          : 'Tidak ada sesi yang cocok untuk dihapus.')
      } else if (result.skipped > 0) {
        toast.success(`${result.deleted.toLocaleString('id-ID')} sesi dihapus. ${result.skipped.toLocaleString('id-ID')} sesi aktif dilewati.`)
      } else {
        toast.success(`${result.deleted.toLocaleString('id-ID')} sesi dihapus.`)
      }
      onClose()
    } catch (failure) {
      if (isReauthError(failure)) {
        setAskReauth(true)
        return
      }
      toast.error(failure instanceof Error ? failure.message : 'Gagal menghapus riwayat sesi.')
    } finally {
      setBusy(false)
    }
  }

  if (askReauth) {
    return <DeleteReauthDialog onCancel={() => { setAskReauth(false); onClose() }} onConfirmed={async () => {
      setAskReauth(false)
      await execute()
    }} />
  }

  const count = preview.data?.count ?? 0
  const skipped = preview.data?.skipped ?? 0
  const canSubmit = !busy && !preview.isLoading && !preview.error && count > 0

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{deletedScope ? 'Hapus riwayat server yang dihapus' : 'Hapus riwayat sesi'}</DialogTitle>
        <DialogDescription>
          Pilih sesi yang sudah selesai berdasarkan waktu berakhirnya. Sesi yang masih berjalan, bisa dilanjutkan, atau menunggu koneksi tidak pernah dihapus.
          {deletedScope ? ' Termasuk sesi lama yang tidak tampil di daftar karena rekamannya sudah terhapus.' : ''}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-2">
          {RANGE_OPTIONS.map((option) => <label key={String(option.value)} className={cn(
            'flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm',
            range === option.value && 'border-primary bg-muted/40',
          )}>
            <input type="radio" name="history-delete-range" checked={range === option.value} onChange={() => setRange(option.value)} disabled={busy} />
            <span>{option.label}</span>
          </label>)}
        </div>
        <div className="rounded-md bg-muted/60 px-3 py-2.5 text-sm space-y-1">
          {preview.error
            ? <p className="text-destructive">{preview.error.message}</p>
            : preview.isLoading || !preview.data
              ? <p role="status" className="text-muted-foreground">Menghitung jumlah sesi…</p>
              : <>
                  <p className="font-medium">
                    {count > 0
                      ? `Akan menghapus ${count.toLocaleString('id-ID')} sesi beserta rekamannya.`
                      : 'Tidak ada sesi yang cocok untuk dihapus.'}
                  </p>
                  {skipped > 0 && <p className="text-xs text-muted-foreground">
                    {skipped.toLocaleString('id-ID')} sesi masih berjalan, bisa dilanjutkan, atau menunggu koneksi dan akan dilewati.
                  </p>}
                </>}
        </div>
        <PermanentDeleteWarnings />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
        <Button type="button" variant="destructive" disabled={!canSubmit} onClick={() => void execute()}>
          {busy ? 'Menghapus…' : count > 0 ? `Hapus ${count.toLocaleString('id-ID')} sesi` : 'Hapus'}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function deletionSummary(entry: HistoryDeletionEntry, showServer: boolean) {
  const where = showServer ? ` di ${entry.server_name}` : ''
  if (entry.kind === 'single') {
    const who = entry.target_user_name ? ` milik ${entry.target_user_name}` : ''
    const started = entry.target_started_at ? ` (mulai ${formatDateTime(entry.target_started_at)})` : ''
    return `${entry.actor_name} menghapus 1 sesi${who}${started}${where}.`
  }
  const range = historyDeleteRangeLabel(entry.range_days ?? 'all')
  return `${entry.actor_name} menghapus ${entry.deleted_count.toLocaleString('id-ID')} sesi (${range})${where}.`
}

function DeletionLog({ serverId, deleted }: { serverId: ServerScope; deleted: boolean }) {
  const { data, error } = useQuery<HistoryDeletionEntry[]>({ queryKey: [`/api/admin/servers/${serverId}/sessions/deletions`] })
  if (error || !data) return null
  return <div className="border-t pt-4 space-y-2">
    <h3 className="text-xs font-medium text-muted-foreground">Riwayat penghapusan</h3>
    {data.length === 0
      ? <p className="text-xs text-muted-foreground">Belum ada penghapusan.</p>
      : <ul className="space-y-1 text-xs text-muted-foreground">
          {data.map((entry) => <li key={entry.id} className="break-words">
            <span className="whitespace-nowrap">{formatDateTime(entry.at)}</span> · {deletionSummary(entry, deleted)}
          </li>)}
        </ul>}
  </div>
}

/** The sessions of one server, or of the deleted ones (for admins), newest first, with playback and admin deletion. */
export function SessionHistory({ serverId, admin }: { serverId: ServerScope; admin: boolean }) {
  const deleted = serverId === DELETED_SERVERS
  const { data, error } = useQuery<SessionHistoryEntry[]>({ queryKey: [`/api/servers/${serverId}/sessions`], refetchInterval: deleted ? false : 30_000 })
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat riwayat…</p>

  return <div className="space-y-4">
    {admin && (deleted || data.length > 0) && <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">
        {deleted
          ? `Menampilkan paling banyak ${DELETED_HISTORY_MAX.toLocaleString('id-ID')} sesi terbaru yang rekamannya masih tersimpan.`
          : `Menampilkan paling banyak 200 sesi terbaru.`}
      </p>
      <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}><Trash2 />Hapus riwayat</Button>
    </div>}
    {!data.length
      ? <p className="text-sm text-muted-foreground">{deleted ? 'Tidak ada sesi dari server yang dihapus.' : admin ? 'Belum ada sesi terminal di server ini.' : 'Anda belum pernah membuka terminal di server ini.'}</p>
      : <>
          <ul role="list" className="divide-y sm:hidden">
            {data.map((session) => <li key={session.id} className="min-w-0 space-y-2.5 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium break-words">{session.user_name}</p>
                {deleted && <p className="text-xs break-words text-muted-foreground">{session.server_name}</p>}
              </div>
              <dl className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Akun</dt>
                <dd className="min-w-0"><Badge variant={session.linux_user === 'root' ? 'outline' : 'secondary'} className="max-w-full font-mono text-xs break-all whitespace-normal">{session.linux_user}</Badge></dd>
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Mulai</dt>
                <dd className="min-w-0 break-words">{formatDateTime(session.started_at)}</dd>
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Selesai</dt>
                <dd className="min-w-0 break-words">{session.ended_at ? formatDateTime(session.ended_at) : '-'}</dd>
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Keterangan</dt>
                <dd className="min-w-0 break-words">{session.end_reason ? END_LABELS[session.end_reason] : <Badge variant="success">Berjalan</Badge>}</dd>
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {session.recording
                  ? <Button size="sm" variant="outline" asChild><Link to={`/app/servers/${serverId}/sessions/${session.id}`}><Play />Putar</Link></Button>
                  : <span className="text-xs text-muted-foreground">Rekaman dihapus</span>}
                {admin && session.ended_at && (
                  <Button size="sm" variant="ghost" aria-label={`Hapus sesi #${session.id}`} title="Hapus sesi"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => setDeleting({ id: session.id, user_name: session.user_name, started_at: session.started_at, server_name: session.server_name })}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            </li>)}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>{deleted && <th className="py-2 pr-4 font-medium">Server</th>}<th className="py-2 pr-4 font-medium">Pengguna</th><th className="py-2 pr-4 font-medium">Akun</th><th className="py-2 pr-4 font-medium">Mulai</th><th className="py-2 pr-4 font-medium">Selesai</th><th className="py-2 pr-4 font-medium">Keterangan</th><th className="py-2" /></tr>
              </thead>
              <tbody className="divide-y">
                {data.map((session) => <tr key={session.id}>
                  {deleted && <td className="py-2 pr-4">{session.server_name}</td>}
                  <td className="py-2 pr-4 font-medium">{session.user_name}</td>
                  <td className="py-2 pr-4"><Badge variant={session.linux_user === 'root' ? 'outline' : 'secondary'} className="font-mono text-xs">{session.linux_user}</Badge></td>
                  <td className="py-2 pr-4 whitespace-nowrap">{formatDateTime(session.started_at)}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{session.ended_at ? formatDateTime(session.ended_at) : '-'}</td>
                  <td className="py-2 pr-4">{session.end_reason ? END_LABELS[session.end_reason] : <Badge variant="success">Berjalan</Badge>}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {session.recording
                        ? <Button size="sm" variant="outline" asChild><Link to={`/app/servers/${serverId}/sessions/${session.id}`}><Play />Putar</Link></Button>
                        : <span className="text-xs text-muted-foreground">Rekaman dihapus</span>}
                      {admin && session.ended_at && (
                        <Button size="sm" variant="ghost" aria-label={`Hapus sesi #${session.id}`} title="Hapus sesi"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleting({ id: session.id, user_name: session.user_name, started_at: session.started_at, server_name: session.server_name })}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </>}
    {admin && <DeletionLog serverId={serverId} deleted={deleted} />}
    {deleting && <DeleteSessionDialog serverId={serverId} target={deleting} onClose={() => setDeleting(null)} />}
    {bulkOpen && <BulkDeleteDialog serverId={serverId} deletedScope={deleted} onClose={() => setBulkOpen(false)} />}
  </div>
}

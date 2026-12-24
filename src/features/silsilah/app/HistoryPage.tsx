/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import type { Change, ChangesPage, UndoResult } from '../contract'
import { useAccess, useLive } from './api'
import { OfflineNotice } from './OfflineNotice'
import { useOnline } from './offline'
import { selectClass } from './edit/common'

const ACTIONS = { create: 'Tambah', update: 'Ubah', delete: 'Hapus', import: 'Impor' } as const
const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

/** Everything that changed in the tree, newest first. */
export default function HistoryPage() {
  useLive()
  const online = useOnline()
  const canEdit = (useAccess().data?.me.canEdit ?? false) && online
  const [undoing, setUndoing] = useState(false)
  const [action, setAction] = useState('')
  const [user, setUser] = useState('')
  const query = useInfiniteQuery({
    queryKey: ['/api/silsilah/changes', action, user],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => request<ChangesPage>(`/api/silsilah/changes?${new URLSearchParams({ ...(pageParam ? { cursor: String(pageParam) } : {}), ...(action ? { action } : {}), ...(user ? { user } : {}) })}`),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  })
  const changes: Change[] = query.data?.pages.flatMap((page) => page.changes) ?? []
  // The account filter offers the accounts seen in the history so far.
  const accounts = [...new Map(changes.filter((change) => change.userId !== null).map((change) => [change.userId!, change.userName])).entries()]

  async function undo() {
    setUndoing(true)
    try {
      const result = await request<UndoResult>('/api/silsilah/undo', 'POST')
      toast.success(`Diurungkan: ${result.undone.join(' ')}`)
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal mengurungkan. Coba lagi.')
    } finally {
      setUndoing(false)
    }
  }

  return <div className="space-y-6">
    <OfflineNotice />
    <PageHeader title="Riwayat" description="Semua perubahan pada silsilah, dari yang terbaru."
      actions={canEdit ? <Button disabled={undoing} onClick={() => void undo()} variant="outline"><Undo2 />Urungkan perubahan terakhir saya</Button> : undefined} />
    <div className="flex flex-wrap gap-3">
      <select aria-label="Jenis perubahan" className={`${selectClass} w-44`} onChange={(event) => setAction(event.target.value)} value={action}>
        <option value="">Semua perubahan</option>
        {Object.entries(ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select aria-label="Akun" className={`${selectClass} w-44`} onChange={(event) => setUser(event.target.value)} value={user}>
        <option value="">Semua akun</option>
        {accounts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    {query.isLoading && online ? <Skeleton className="h-64 w-full" /> : changes.length === 0 ? <p className="text-sm text-muted-foreground">{!online || query.error ? 'Riwayat tidak bisa dimuat. Periksa sambungan.' : 'Belum ada perubahan.'}</p> : <ul className="divide-y rounded-lg border">
      {changes.map((change) => <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm" key={change.id}>
        <span className="flex min-w-0 items-center gap-2">
          <Badge variant={change.action === 'delete' ? 'destructive' : 'secondary'}>{ACTIONS[change.action]}</Badge>
          {change.undone ? <Badge variant="outline">Diurungkan</Badge> : null}
          {change.entity === 'person' && change.entityId && change.action !== 'delete'
            ? <Link className="min-w-0 truncate hover:underline" to={`/app/orang/${change.entityId}`}>{change.summary}</Link>
            : <span className="min-w-0 truncate">{change.summary}</span>}
        </span>
        <span className="text-muted-foreground">{change.userName} · {when.format(new Date(change.at))}</span>
      </li>)}
    </ul>}
    {query.hasNextPage ? <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} variant="outline">{query.isFetchingNextPage ? 'Memuat…' : 'Muat lebih banyak'}</Button> : null}
  </div>
}

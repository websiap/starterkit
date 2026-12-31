/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { DELETED_SERVERS, END_LABELS, type SessionHistoryEntry } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { formatDateTime } from './format'

/** The sessions of one server, or of the deleted ones (for admins), newest first, with a link to each recording. */
export function SessionHistory({ serverId, admin }: { serverId: number | typeof DELETED_SERVERS; admin: boolean }) {
  const deleted = serverId === DELETED_SERVERS
  const { data, error } = useQuery<SessionHistoryEntry[]>({ queryKey: [`/api/servers/${serverId}/sessions`], refetchInterval: deleted ? false : 30_000 })
  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat riwayat…</p>
  if (!data.length) return <p className="text-sm text-muted-foreground">{deleted ? 'Tidak ada sesi dari server yang dihapus.' : admin ? 'Belum ada sesi terminal di server ini.' : 'Anda belum pernah membuka terminal di server ini.'}</p>
  return <div className="overflow-x-auto">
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
          <td className="py-2 text-right">
            {session.recording
              ? <Button size="sm" variant="outline" asChild><Link to={`/app/servers/${serverId}/sessions/${session.id}`}><Play />Putar</Link></Button>
              : <span className="text-xs text-muted-foreground">Rekaman dihapus</span>}
          </td>
        </tr>)}
      </tbody>
    </table>
  </div>
}

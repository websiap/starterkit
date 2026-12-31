/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, Server as ServerIcon, SquareTerminal } from 'lucide-react'
import type { Server, ServerView } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { EmptyState, PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'
import { statusLabel } from './format'
import { AddServerDialog } from './ServerDialogs'
import { ServerActions } from './ServerActions'
import { MetricsLine, OutdatedBadge } from './Metrics'

export function StatusBadge({ server }: { server: Server }) {
  return <Badge variant={server.online ? 'success' : server.enrolled ? 'secondary' : 'warning'}>{statusLabel(server)}</Badge>
}

export default function ServerList() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<ServerView[]>({ queryKey: ['/api/servers'], refetchInterval: 30_000 }) // as often as agents send metrics: each refresh asks every online server's relay
  const [adding, setAdding] = useState(false)

  return <div className="space-y-6">
    <PageHeader title="Server" description={admin ? 'Server yang tersambung lewat agent. Admin masuk sebagai root; member memakai akun Linux yang Anda pilih.' : 'Server yang boleh Anda akses. Akun Linux yang dipakai tampil di setiap server.'}
      actions={admin && <Button onClick={() => setAdding(true)}><Plus />Tambah server</Button>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat server…</p>}
    {data?.length === 0 && <EmptyState icon={ServerIcon} title={admin ? 'Belum ada server' : 'Belum ada server untuk Anda'}
      description={admin ? 'Tambahkan server, lalu jalankan satu perintah di sana. Server tanpa IP publik pun bisa.' : 'Minta admin memberi akses ke server.'}
      action={admin && <Button onClick={() => setAdding(true)}><Plus />Tambah server</Button>} />}
    {!!data?.length && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {data.map((server) => <Card key={server.id} className="min-w-0">
        <CardContent className="min-w-0 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <Link to={`/app/servers/${server.id}`} className="block truncate font-medium hover:text-primary hover:underline">{server.name}</Link>
              <p className="truncate text-sm text-muted-foreground">{server.hostname ? `${server.hostname} · ${server.os}` : 'Agent belum terpasang'}</p>
            </div>
            {admin && <ServerActions server={server} />}
          </div>
          {server.metrics && <MetricsLine metrics={server.metrics} />}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap gap-1.5">
              <StatusBadge server={server} />
              <Badge variant={server.linux_user === 'root' ? 'outline' : 'secondary'} className="font-mono text-xs">{server.linux_user}</Badge>
              <OutdatedBadge server={server} />
            </span>
            {server.online
              ? <Button size="sm" asChild><Link to={`/app/servers/${server.id}/terminal`}><SquareTerminal />Terminal</Link></Button>
              : <Button size="sm" variant="outline" disabled><SquareTerminal />Terminal</Button>}
          </div>
        </CardContent>
      </Card>)}
    </div>}
    {admin && <p className="text-sm"><Link to="/app/servers/deleted" className="text-muted-foreground hover:text-foreground hover:underline">Server yang dihapus</Link></p>}
    {adding && <AddServerDialog onClose={() => setAdding(false)} />}
  </div>
}

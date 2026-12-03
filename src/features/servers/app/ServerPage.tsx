/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { SquareTerminal, X } from 'lucide-react'
import { toast } from 'sonner'
import type { ServerDetail, TerminalSession } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'
import { formatDateTime } from './format'
import { StatusBadge } from './ServerList'
import { ServerActions } from './ServerActions'

export default function ServerPage() {
  const { id } = useParams()
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<ServerDetail>({ queryKey: [`/api/servers/${id}`], refetchInterval: 10_000 })
  const [closing, setClosing] = useState<TerminalSession | null>(null)

  if (error) return error.message === 'Server tidak ditemukan.' || error.message === 'ID tidak valid.' ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat server…</p>
  const { server, sessions } = data
  const facts: [string, string][] = [
    ['Status', ''],
    ['Hostname', server.hostname ?? '-'],
    ['Sistem operasi', server.os ? `${server.os} (${server.arch})` : '-'],
    ['Versi agent', server.agent_version ?? '-'],
    ['Terakhir terlihat', server.last_seen ? formatDateTime(server.last_seen) : '-'],
  ]

  async function forceClose(session: TerminalSession) {
    await request(`/api/admin/servers/${server.id}/sessions/${session.id}/close`, 'POST')
    toast.success('Sesi ditutup.')
  }

  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/servers', label: 'Server' }} title={server.name}
      actions={<>
        {server.online
          ? <Button asChild><Link to={`/app/servers/${server.id}/terminal`}><SquareTerminal />Buka terminal</Link></Button>
          : <Button disabled><SquareTerminal />Buka terminal</Button>}
        {admin && <ServerActions server={server} afterDelete="/app/servers" />}
      </>} />
    <Card>
      <CardHeader><CardTitle>Ringkasan</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2">
          {facts.map(([label, value]) => <div key={label} className="space-y-1">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd>{label === 'Status' ? <StatusBadge server={server} /> : value}</dd>
          </div>)}
        </dl>
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Sesi terminal berjalan</CardTitle></CardHeader>
      <CardContent>
        {sessions.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada sesi yang berjalan.</p>
          : <ul className="divide-y">{sessions.map((session) => <li key={session.id} className="flex items-center justify-between gap-2 py-2">
            <span className="text-sm"><span className="font-medium">{session.user_name}</span> sejak {formatDateTime(session.started_at)}</span>
            {admin && <Button size="sm" variant="outline" onClick={() => setClosing(session)}><X />Tutup paksa</Button>}
          </li>)}</ul>}
      </CardContent>
    </Card>
    <ConfirmDialog open={closing !== null} onOpenChange={(open) => { if (!open) setClosing(null) }} destructive confirmLabel="Tutup sesi"
      title={`Tutup sesi ${closing?.user_name ?? ''}?`} description="Shell di server dihentikan. Perintah yang sedang berjalan di sesi itu ikut berhenti, kecuali yang berjalan di tmux atau screen."
      onConfirm={() => closing && forceClose(closing)} />
  </div>
}

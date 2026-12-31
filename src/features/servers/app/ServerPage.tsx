/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { SquareTerminal, X } from 'lucide-react'
import { toast } from 'sonner'
import { AGENT_VERSION, agentOutdated, type ServerDetail, type TerminalSession } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'
import { formatDateTime } from './format'
import { StatusBadge } from './ServerList'
import { ServerActions } from './ServerActions'
import { SessionHistory } from './SessionHistory'
import { AccessPanel } from './AccessPanel'
import { MetricsPanel } from './Metrics'
import { cn } from '@/ui/utils'

type Tab = 'ringkasan' | 'riwayat' | 'akses'

export default function ServerPage() {
  const { id } = useParams()
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<ServerDetail>({ queryKey: [`/api/servers/${id}`], refetchInterval: 30_000 })
  const [closing, setClosing] = useState<TerminalSession | null>(null)
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab') as Tab | null
  const tab: Tab = requested === 'riwayat' || (requested === 'akses' && admin) ? requested : 'ringkasan'
  const tabs: [Tab, string][] = [['ringkasan', 'Ringkasan'], ['riwayat', 'Riwayat sesi'], ...(admin ? [['akses', 'Akses'] as [Tab, string]] : [])]

  if (error) return error.message === 'Server tidak ditemukan.' || error.message === 'ID tidak valid.' ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat server…</p>
  const { server, sessions } = data
  const facts: [string, string][] = [
    ['Status', ''],
    ['Akun terminal', server.linux_user],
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
    <div role="tablist" className="flex gap-1 border-b">
      {tabs.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value}
        className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
        onClick={() => setParams(value === 'ringkasan' ? {} : { tab: value }, { replace: true })}>{label}</button>)}
    </div>
    {tab === 'riwayat' && <Card><CardContent><SessionHistory serverId={server.id} admin={admin} /></CardContent></Card>}
    {tab === 'akses' && <AccessPanel serverId={server.id} serverName={server.name} serverOnline={server.online} agentSupportsLinuxUser={server.linux_user_supported} />}
    {tab === 'ringkasan' && <>
    {server.online && server.linux_user !== 'root' && !server.linux_user_supported && <Alert variant="destructive" role="alert"><AlertDescription>
      <p>Agent di server ini belum mendukung akun Linux non-root. Minta admin memperbarui agent di server ini terlebih dahulu.</p>
    </AlertDescription></Alert>}
    {agentOutdated(server.agent_version) && <Alert role="status"><AlertDescription>
      <p>Agent di server ini versi {server.agent_version}; versi terbaru {AGENT_VERSION}.{admin ? ' Untuk memperbarui, pilih "Perintah pemasangan baru" di menu aksi server, lalu jalankan perintahnya di server.' : ' Minta admin memperbaruinya.'}</p>
    </AlertDescription></Alert>}
    <Card>
      <CardHeader><CardTitle>Ringkasan</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2">
          {facts.map(([label, value]) => <div key={label} className="space-y-1">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd>{label === 'Status' ? <StatusBadge server={server} /> : label === 'Akun terminal' ? <Badge variant={value === 'root' ? 'outline' : 'secondary'} className="font-mono text-xs">{value}</Badge> : value}</dd>
          </div>)}
        </dl>
      </CardContent>
    </Card>
    {server.online && <Card>
      <CardHeader><CardTitle>Sumber daya</CardTitle></CardHeader>
      <CardContent>
        {server.metrics ? <MetricsPanel metrics={server.metrics} />
          : <p className="text-sm text-muted-foreground">Menunggu laporan pertama dari agent (setiap 30 detik).</p>}
      </CardContent>
    </Card>}
    <Card>
      <CardHeader><CardTitle>Sesi terminal berjalan</CardTitle></CardHeader>
      <CardContent>
        {sessions.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada sesi yang berjalan.</p>
          : <ul className="divide-y">{sessions.map((session) => <li key={session.id} className="flex items-center justify-between gap-2 py-2">
            <span className="text-sm"><span className="font-medium">{session.user_name}</span> <span className="font-mono text-xs text-muted-foreground">({session.linux_user})</span> sejak {formatDateTime(session.started_at)}</span>
            {admin && <Button size="sm" variant="outline" onClick={() => setClosing(session)}><X />Tutup paksa</Button>}
          </li>)}</ul>}
      </CardContent>
    </Card>
    </>}
    <ConfirmDialog open={closing !== null} onOpenChange={(open) => { if (!open) setClosing(null) }} destructive confirmLabel="Tutup sesi"
      title={`Tutup sesi ${closing?.user_name ?? ''}?`} description="Shell di server dihentikan. Perintah yang sedang berjalan di sesi itu ikut berhenti, kecuali yang berjalan di tmux atau screen."
      onConfirm={() => closing && forceClose(closing)} />
  </div>
}

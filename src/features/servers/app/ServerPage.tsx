/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, SquareTerminal, X } from 'lucide-react'
import { toast } from 'sonner'
import { AGENT_VERSION, agentOutdated, updateCommand, type AgentUpdate, type ServerDetail, type TerminalSession } from '@/features/servers/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Label } from '@/ui/components/label'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import { PasswordInput } from '@/ui/PasswordInput'
import { RequestError, request, type Workspace } from '@/ui/shared'
import { formatDateTime } from './format'
import { StatusBadge } from './ServerList'
import { ServerActions } from './ServerActions'
import { SessionHistory } from './SessionHistory'
import { AccessPanel, CopyCommand } from './AccessPanel'
import { MetricsPanel } from './Metrics'
import { cn } from '@/ui/utils'

type Tab = 'ringkasan' | 'riwayat' | 'akses'

const UPDATE_STATUS_LABELS: Record<AgentUpdate['status'], string> = {
  requested: 'Menunggu agent…',
  restarting: 'Memulai ulang agent…',
  succeeded: 'Berhasil',
  failed: 'Gagal',
}

export default function ServerPage() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<ServerDetail>({ queryKey: [`/api/servers/${id}`], refetchInterval: 30_000 })
  const [closing, setClosing] = useState<TerminalSession | null>(null)
  const [confirmUpdate, setConfirmUpdate] = useState(false)
  const [updateReauth, setUpdateReauth] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab') as Tab | null
  const tab: Tab = requested === 'riwayat' || (requested === 'akses' && admin) ? requested : 'ringkasan'
  const tabs: [Tab, string][] = [['ringkasan', 'Ringkasan'], ['riwayat', 'Riwayat sesi'], ...(admin ? [['akses', 'Akses'] as [Tab, string]] : [])]

  if (error) return error.message === 'Server tidak ditemukan.' || error.message === 'ID tidak valid.' ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat server…</p>
  const { server, sessions, updates = [] } = data
  const latestUpdate = updates[0] ?? null
  const updateRunning = latestUpdate?.status === 'requested' || latestUpdate?.status === 'restarting'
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

  async function startAgentUpdate() {
    setUpdating(true)
    try {
      const result = await request<{ update: AgentUpdate; closed_sessions: number }>(`/api/admin/servers/${server.id}/update-agent`, 'POST')
      await queryClient.invalidateQueries({ queryKey: [`/api/servers/${id}`] })
      setConfirmUpdate(false)
      toast.success(`Pembaruan agent ke ${result.update.to_version} dimulai.`)
    } catch (failure) {
      if (failure instanceof RequestError && (failure.data as { code?: string } | null)?.code === 'reauth') {
        setConfirmUpdate(false)
        setUpdateReauth(true)
        return
      }
      toast.error(failure instanceof Error ? failure.message : 'Gagal memulai pembaruan agent.')
    } finally {
      setUpdating(false)
    }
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
    {admin && server.enrolled && !server.online && <Alert role="status"><AlertDescription className="space-y-1">
      <p className="font-medium">Server sedang offline.</p>
      <p>Jika agent berhenti, terhapus, atau sempat terputus saat pemasangan ulang: masuk ke server lewat SSH atau konsol provider VPS, pilih &ldquo;Pasang ulang agent&rdquo; di menu aksi server untuk membuat perintah baru, lalu jalankan perintah itu di sana. Hak akses dan riwayat sesi tetap tersimpan.</p>
      <p className="text-xs text-muted-foreground">Jangan jalankan perintah &ldquo;Pasang ulang agent&rdquo; di terminal aplikasi ini.</p>
    </AlertDescription></Alert>}
    {agentOutdated(server.agent_version) && (!admin || server.online) && <Alert role="status"><AlertDescription className="space-y-2">
      {!admin
        ? <p>Agent di server ini versi {server.agent_version}; versi terbaru {AGENT_VERSION}. Minta admin memperbaruinya.</p>
        : server.self_update_supported
          ? <>
              <p>Agent di server ini versi {server.agent_version}; versi terbaru {AGENT_VERSION}. Tekan tombol di bawah untuk memperbarui agent (pengaturan dan akses tetap sama). Semua sesi terminal yang sedang berjalan akan ditutup.</p>
              <Button size="sm" disabled={updating || updateRunning} onClick={() => setConfirmUpdate(true)}>
                <RefreshCw />{updateRunning ? 'Pembaruan sedang berjalan…' : 'Perbarui agent'}
              </Button>
            </>
          : <>
              <p>Agent di server ini versi {server.agent_version}; versi terbaru {AGENT_VERSION}. Jalankan perintah ini untuk memperbarui agent (pengaturan dan akses tetap sama):</p>
              <CopyCommand command={updateCommand(window.location.origin)} />
              <p className="text-xs text-muted-foreground">Perintah ini boleh dijalankan di terminal aplikasi ini atau lewat SSH. Semua terminal yang sedang terbuka akan tertutup sebentar saat agent dimulai ulang. Cukup dijalankan sekali; pembaruan berikutnya bisa lewat tombol &ldquo;Perbarui agent&rdquo;.</p>
            </>}
    </AlertDescription></Alert>}
    {admin && latestUpdate && (latestUpdate.status === 'failed'
      ? <Alert variant="destructive" role="alert"><AlertDescription>
          <p>Pembaruan agent {latestUpdate.from_version} → {latestUpdate.to_version} gagal{latestUpdate.error ? `: ${latestUpdate.error}` : '.'} (oleh {latestUpdate.actor_name}, {formatDateTime(latestUpdate.started_at)}).</p>
        </AlertDescription></Alert>
      : updateRunning
        ? <Alert role="status"><AlertDescription>
            <p>Pembaruan agent {latestUpdate.from_version} → {latestUpdate.to_version}: {UPDATE_STATUS_LABELS[latestUpdate.status]} (dimulai oleh {latestUpdate.actor_name}, {formatDateTime(latestUpdate.started_at)}).</p>
          </AlertDescription></Alert>
        : null)}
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
    {admin && updates.length > 0 && <Card>
      <CardHeader><CardTitle>Riwayat pembaruan agent</CardTitle></CardHeader>
      <CardContent>
        <ul className="divide-y text-sm">{updates.map((item) => <li key={item.id} className="space-y-1 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><span className="font-mono text-xs">{item.from_version} → {item.to_version}</span> · {item.actor_name}</span>
            <Badge variant={item.status === 'succeeded' ? 'success' : item.status === 'failed' ? 'destructive' : 'secondary'}>{UPDATE_STATUS_LABELS[item.status]}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">{formatDateTime(item.started_at)}{item.error ? ` · ${item.error}` : ''}</p>
        </li>)}</ul>
      </CardContent>
    </Card>}
    </>}
    <ConfirmDialog open={confirmUpdate} onOpenChange={(open) => { if (!open && !updating) setConfirmUpdate(false) }}
      title={`Perbarui agent ke ${AGENT_VERSION}?`}
      description={sessions.length > 0
        ? `Versi saat ini ${server.agent_version}. Semua ${sessions.length} sesi terminal yang sedang berjalan di server ini akan ditutup. Bila versi baru gagal tersambung dalam 2 menit, agent lama akan dikembalikan otomatis.`
        : `Versi saat ini ${server.agent_version}. Tidak ada sesi terminal yang sedang berjalan. Bila versi baru gagal tersambung dalam 2 menit, agent lama akan dikembalikan otomatis.`}
      confirmLabel="Perbarui agent"
      onConfirm={() => startAgentUpdate()} />
    {updateReauth && <FormDialog title="Konfirmasi kata sandi" submit="Perbarui agent" busyLabel="Memeriksa…"
      description="Ketik kata sandi Anda lagi untuk memperbarui agent di server ini; konfirmasi berlaku 10 menit."
      onClose={() => setUpdateReauth(false)}
      onSubmit={async (form) => { await request('/api/servers/reauth', 'POST', { password: form.get('password') }); setUpdateReauth(false); await startAgentUpdate() }}>
      <div className="grid gap-2">
        <Label htmlFor="update-reauth-password">Kata sandi</Label>
        <PasswordInput id="update-reauth-password" name="password" autoComplete="current-password" required autoFocus />
      </div>
    </FormDialog>}
    <ConfirmDialog open={closing !== null} onOpenChange={(open) => { if (!open) setClosing(null) }} destructive confirmLabel="Tutup sesi"
      title={`Tutup sesi ${closing?.user_name ?? ''}?`} description="Shell di server dihentikan. Perintah yang sedang berjalan di sesi itu ikut berhenti, kecuali yang berjalan di tmux atau screen."
      onConfirm={() => closing && forceClose(closing)} />
  </div>
}

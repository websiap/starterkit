/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  Fingerprint,
  KeyRound,
  MoreVertical,
  Pencil,
  Plus,
  Server as ServerIcon,
  Trash2,
} from 'lucide-react'
import type { ServerCredentialsResponse, ServerListResponse, ServerView } from '@/features/agents/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/components/dropdown-menu'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { formatDateTime, formatPercent, formatRate, formatUptime, statusMeta } from './format'
import {
  AddServerDialog,
  DeleteServerDialog,
  InstructionsDialog,
  RenameServerDialog,
  ResetFingerprintDialog,
  RotateTokenDialog,
  UninstallDialog,
} from './ServerDialogs'

function UsageBar({ label, value }: { label: string; value: number | null }) {
  const pct = value !== null && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const barColor = pct >= 90 ? 'bg-destructive' : pct >= 75 ? 'bg-warning' : 'bg-primary'
  return <div className="space-y-1">
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{formatPercent(value)}</span>
    </div>
    <div
      className="h-1.5 overflow-hidden rounded-full bg-muted"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div className={cn('h-full rounded-full transition-all', barColor)} style={{ width: `${pct}%` }} />
    </div>
  </div>
}

function ServerActions({ server, onRename, onRotate, onResetFingerprint, onDelete }: {
  server: ServerView
  onRename: () => void
  onRotate: () => void
  onResetFingerprint: () => void
  onDelete: () => void
}) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size="icon-sm" aria-label={`Aksi untuk ${server.name}`}>
        <MoreVertical className="size-4" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={onRename}>
        <Pencil />
        Ubah nama
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onRotate}>
        <KeyRound />
        Buat token baru
      </DropdownMenuItem>
      {server.has_fingerprint && <DropdownMenuItem onSelect={onResetFingerprint}>
        <Fingerprint />
        Setel ulang sidik jari
      </DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={onDelete}>
        <Trash2 />
        Hapus server
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

export default function ServersPage() {
  const { data, error } = useQuery<ServerListResponse>({
    queryKey: ['/api/admin/servers'],
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  })
  const [adding, setAdding] = useState(false)
  const [credentials, setCredentials] = useState<ServerCredentialsResponse | null>(null)
  const [renaming, setRenaming] = useState<ServerView | null>(null)
  const [rotating, setRotating] = useState<ServerView | null>(null)
  const [resetting, setResetting] = useState<ServerView | null>(null)
  const [deleting, setDeleting] = useState<ServerView | null>(null)
  const [uninstalling, setUninstalling] = useState<string | null>(null)

  const servers = data?.servers ?? []

  return <div className="space-y-6">
    <PageHeader
      title="Server"
      description="Daftar server yang dipantau lewat agent Beszel. Nilai diperbarui setiap 30 detik saat halaman terbuka."
      actions={<Button onClick={() => setAdding(true)}><Plus />Tambah server</Button>}
    />

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat server…</p>}

    {data && servers.length === 0 && <EmptyState
      icon={ServerIcon}
      title="Belum ada server"
      description="Tambahkan server, lalu pasang agent Beszel menggunakan instruksi yang ditampilkan."
      action={<Button onClick={() => setAdding(true)}><Plus />Tambah server</Button>}
    />}

    {servers.length > 0 && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {servers.map((server) => {
        const meta = statusMeta(server.status)
        const live = server.live
        const showMetrics = server.status === 'up' && live
        const subtitle = server.hostname
          ? [server.hostname, server.os_name].filter(Boolean).join(' · ')
          : 'Agent belum terhubung'
        return <Card key={server.id} className="min-w-0">
          <CardContent className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <Link to={`/admin/servers/${server.id}`} className="block truncate font-semibold leading-snug hover:text-primary hover:underline">
                  {server.name}
                </Link>
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              </div>
              <ServerActions
                server={server}
                onRename={() => setRenaming(server)}
                onRotate={() => setRotating(server)}
                onResetFingerprint={() => setResetting(server)}
                onDelete={() => setDeleting(server)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={meta.variant}>{meta.label}</Badge>
              {(live?.agentVersion || server.agent_version) && (
                <Badge variant="outline" className="font-mono text-xs">
                  v{live?.agentVersion || server.agent_version}
                </Badge>
              )}
            </div>

            {showMetrics ? (
              <div className="space-y-3">
                <div className="space-y-2">
                  <UsageBar label="CPU" value={live.cpu} />
                  <UsageBar label="Memori" value={live.mem} />
                  <UsageBar label="Disk" value={live.dsk} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t pt-2.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-2 tabular-nums">
                    <span className="inline-flex items-center gap-0.5"><ArrowUp className="size-3" />{formatRate(live.bwTx)}</span>
                    <span className="inline-flex items-center gap-0.5"><ArrowDown className="size-3" />{formatRate(live.bwRx)}</span>
                  </span>
                  <span className="tabular-nums">Aktif {formatUptime(live.uptime)}</span>
                </div>
              </div>
            ) : server.status === 'down' ? (
              <p className="text-xs text-muted-foreground">
                Terakhir terlihat: {formatDateTime(server.last_seen_at ?? server.down_since)}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Menunggu agent terhubung ke hub.
              </p>
            )}
          </CardContent>
        </Card>
      })}
    </div>}

    {adding && <AddServerDialog
      onClose={() => setAdding(false)}
      onCreated={(next) => {
        setAdding(false)
        setCredentials(next)
      }}
    />}
    {credentials && <InstructionsDialog
      credentials={credentials}
      onClose={() => setCredentials(null)}
    />}
    {renaming && <RenameServerDialog
      server={renaming}
      onClose={() => setRenaming(null)}
    />}
    {rotating && <RotateTokenDialog
      server={rotating}
      onClose={() => setRotating(null)}
      onRotated={(next) => {
        setRotating(null)
        setCredentials(next)
      }}
    />}
    {resetting && <ResetFingerprintDialog
      server={resetting}
      onClose={() => setResetting(null)}
    />}
    {deleting && <DeleteServerDialog
      server={deleting}
      onClose={() => setDeleting(null)}
      onDeleted={() => setUninstalling(deleting.name)}
    />}
    {uninstalling !== null && <UninstallDialog
      serverName={uninstalling}
      onClose={() => setUninstalling(null)}
    />}
  </div>
}

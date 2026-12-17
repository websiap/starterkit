/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Globe, KeyRound, Plus, RotateCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { PingResult, RemoveResult, Site } from '@/features/sites/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, type Workspace } from '@/ui/shared'
import { CONNECTOR_ZIP, STATUS } from './format'
import { AddSiteDialog, ReconnectDialog } from './SiteDialogs'

// Phase 1, step 3: the sites and their connection. Search, filters, tags, and sync come with step 5.

export default function SiteList() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  // While a site waits for its connector, look again every 3 seconds (only while the tab is visible).
  const { data, error } = useQuery<Site[]>({
    queryKey: ['/api/sites'],
    refetchInterval: (query) => query.state.data?.some(site => site.status === 'pending' && site.url) ? 3_000 : false,
  })
  const [adding, setAdding] = useState(false)
  const add = admin && <Button onClick={() => setAdding(true)}><Plus />Tambah situs</Button>

  return <div className="space-y-6">
    <PageHeader title="Situs" description="Situs WordPress yang terhubung lewat Connector Jagawp." actions={add} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat situs…</p>}
    {data?.length === 0 && <EmptyState icon={Globe} title="Belum ada situs"
      description={admin ? <>Tambah situs, lalu pasang <a className="text-primary underline underline-offset-4" href={CONNECTOR_ZIP} download>Connector Jagawp</a> di WordPress-nya.</> : 'Hanya admin yang mengelola situs.'}
      action={add} />}
    {!!data?.length && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {data.map(site => <SiteCard key={site.id} site={site} />)}
    </div>}
    {adding && <AddSiteDialog onClose={() => setAdding(false)} />}
  </div>
}

function SiteCard({ site }: { site: Site }) {
  const [open, setOpen] = useState<'reconnect' | 'remove' | null>(null)
  const [checking, setChecking] = useState(false)
  const status = STATUS[site.status]

  async function check() {
    setChecking(true)
    try {
      const result = await request<PingResult>(`/api/sites/${site.id}/ping`, 'POST')
      if (result.ok) toast.success(`${site.name} terhubung.`)
      else toast.error(result.error)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    } finally {
      setChecking(false)
    }
  }

  async function remove() {
    const result = await request<RemoveResult>(`/api/sites/${site.id}`, 'DELETE')
    if (result.forgotten || !site.url) toast.success(`${site.name} dihapus.`)
    else toast.warning(`${site.name} dihapus dari dashboard. Situs tidak bisa dihubungi, jadi hapus plugin Connector Jagawp di sana secara manual.`)
  }

  return <Card className="min-w-0">
    <CardContent className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="truncate font-medium">{site.name}</p>
          <p className="truncate text-sm text-muted-foreground">{site.url ?? 'Belum terhubung'}</p>
        </div>
        <RowActions label={`Aksi untuk ${site.name}`}
          actions={[{ label: 'Hubungkan ulang', icon: KeyRound, onSelect: () => setOpen('reconnect') }]}
          danger={[{ label: 'Hapus situs', icon: Trash2, onSelect: () => setOpen('remove') }]} />
      </div>
      {site.error && <p className="text-sm text-destructive">{site.error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={status.variant}>{status.label}</Badge>
        {site.url && site.status !== 'connected' && <Button size="sm" variant="outline" disabled={checking} onClick={check}>
          <RotateCw className={checking ? 'animate-spin' : undefined} />{checking ? 'Memeriksa…' : 'Coba lagi'}
        </Button>}
      </div>
    </CardContent>
    {open === 'reconnect' && <ReconnectDialog site={site} onClose={() => setOpen(null)} />}
    <ConfirmDialog open={open === 'remove'} onOpenChange={(value) => { if (!value) setOpen(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${site.name}?`} onConfirm={remove}
      description="Dashboard meminta connector menghapus kuncinya bila situs bisa dihubungi. Situs dihapus dari dashboard dalam kedua kasus; catatan aktivitasnya tetap disimpan." />
  </Card>
}

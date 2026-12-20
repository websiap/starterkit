/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CircleArrowUp, Globe, Plus, RefreshCw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { filterSites, type Client, type Site, type SiteFilter, type SyncResult } from '@/features/sites/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'
import { ago, CONNECTOR_ZIP, selectClass, STATUS } from './format'
import { AddSiteDialog } from './SiteDialogs'
import { SiteStatus } from './SiteStatus'

// SPEC section 5: the home page. It shows stored data only; Sinkronkan is the one thing here that contacts sites.

/** Queues a sync of the sites (all when `ids` is null) and says what happened. */
export async function syncSites(ids: number[] | null) {
  try {
    const result = await request<SyncResult>('/api/sites/sync', 'POST', ids ? { ids } : {})
    const skipped = result.paused + result.unenrolled
    if (!result.queued) toast.error(result.paused ? 'Situs sedang dijeda.' : 'Situs belum terhubung. Tempel kode koneksi di WordPress situs.')
    else toast.success(`Menyinkronkan ${result.queued} situs${skipped ? `; ${skipped} dilewati (dijeda atau belum terhubung)` : ''}.`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
  }
}

const NO_FILTER: SiteFilter = { q: '', status: '', tag: '', client: '', updates: false }

export default function SiteList() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  // While a site has a job queued or running, look again every 3 seconds (only while the tab is visible).
  const { data, error } = useQuery<Site[]>({
    queryKey: ['/api/sites'],
    refetchInterval: (query) => query.state.data?.some(site => site.busy) ? 3_000 : false,
  })
  const { data: clients = [] } = useQuery<Client[]>({ queryKey: ['/api/clients'], enabled: admin })
  const [filter, setFilter] = useState(NO_FILTER)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [adding, setAdding] = useState(false)

  const sites = data ?? []
  const rows = filterSites(sites, filter)
  const selected = rows.filter(site => picked.has(site.id)).map(site => site.id)
  const tags = [...new Set(sites.flatMap(site => site.tags))].sort((a, b) => a.localeCompare(b))
  const pick = (id: number, on: boolean) => setPicked(old => { const next = new Set(old); if (on) next.add(id); else next.delete(id); return next })
  const set = (change: Partial<SiteFilter>) => setFilter(old => ({ ...old, ...change }))

  const actions = admin && <>
    <Button variant="outline" disabled={!sites.length} onClick={() => syncSites(null)}><RefreshCw />Sinkronkan semua</Button>
    <Button onClick={() => setAdding(true)}><Plus />Tambah situs</Button>
  </>

  return <div className="space-y-6">
    <PageHeader title="Situs" description={`${sites.length} situs. Data dari sinkronisasi terakhir; membuka halaman ini tidak menghubungi situs.`} actions={actions} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat situs…</p>}
    {data?.length === 0 && <EmptyState icon={Globe} title="Belum ada situs"
      description={admin ? <>Tambah situs, lalu pasang <a className="text-primary underline underline-offset-4" href={CONNECTOR_ZIP} download>Connector Jagawp</a> di WordPress-nya.</> : 'Hanya admin yang mengelola situs.'}
      action={admin && <Button onClick={() => setAdding(true)}><Plus />Tambah situs</Button>} />}

    {!!data?.length && <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Cari nama atau alamat" aria-label="Cari situs" value={filter.q} onChange={(event) => set({ q: event.target.value })} />
        </div>
        <select className={selectClass} aria-label="Status" value={filter.status} onChange={(event) => set({ status: event.target.value as SiteFilter['status'] })}>
          <option value="">Semua status</option>
          {(['connected', 'error', 'paused', 'pending'] as const).map(status => <option key={status} value={status}>{STATUS[status].label}</option>)}
        </select>
        <select className={selectClass} aria-label="Tag" value={filter.tag} onChange={(event) => set({ tag: event.target.value })}>
          <option value="">Semua tag</option>
          {tags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
        </select>
        {clients.length > 0 && <select className={selectClass} aria-label="Klien" value={filter.client} onChange={(event) => set({ client: event.target.value })}>
          <option value="">Semua klien</option>
          {clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
          <option value="none">Tanpa klien</option>
        </select>}
        <label className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
          <Checkbox checked={filter.updates} onCheckedChange={(value) => set({ updates: value === true })} />Ada pembaruan
        </label>
      </div>

      {selected.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
        <span className="font-medium">{selected.length} dipilih</span>
        <Button size="sm" variant="outline" onClick={async () => { await syncSites(selected); setPicked(new Set()) }}><RefreshCw />Sinkronkan</Button>
        <Button size="sm" variant="outline" asChild><Link to={`/app/pembaruan?sites=${selected.join(',')}`}><CircleArrowUp />Lihat pembaruannya</Link></Button>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setPicked(new Set())}>Batal pilih</Button>
      </div>}

      {!rows.length && <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Tidak ada situs yang cocok dengan pencarian atau filter.</p>}
      {!!rows.length && <>
        <div className="hidden rounded-xl border bg-card md:block">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-8"><Checkbox aria-label="Pilih semua" checked={selected.length === rows.length}
                onCheckedChange={(value) => setPicked(value === true ? new Set(rows.map(site => site.id)) : new Set())} /></TableHead>
              <TableHead>Situs</TableHead><TableHead>Status</TableHead><TableHead>WordPress</TableHead><TableHead>PHP</TableHead>
              <TableHead>Pembaruan</TableHead><TableHead>Klien dan tag</TableHead><TableHead>Sinkron</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map(site => <TableRow key={site.id}>
              <TableCell><Checkbox aria-label={`Pilih ${site.name}`} checked={picked.has(site.id)} onCheckedChange={(value) => pick(site.id, value === true)} /></TableCell>
              <TableCell className="max-w-72"><Link to={`/app/situs/${site.id}`} className="block truncate font-medium hover:text-primary">{site.name}</Link><SiteLine site={site} /></TableCell>
              <TableCell><SiteStatus site={site} /></TableCell>
              <TableCell>{site.wp ?? '-'}</TableCell>
              <TableCell>{site.php ?? '-'}</TableCell>
              <TableCell><Updates site={site} /></TableCell>
              <TableCell><div className="flex flex-wrap gap-1"><ClientBadge site={site} /><Tags tags={site.tags} /></div></TableCell>
              <TableCell className="text-muted-foreground">{ago(site.last_sync_at)}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>
        <div className="space-y-2 md:hidden">{rows.map(site => <div key={site.id} className="flex gap-3 rounded-xl border bg-card p-3">
          <div className="pt-0.5"><Checkbox aria-label={`Pilih ${site.name}`} checked={picked.has(site.id)} onCheckedChange={(value) => pick(site.id, value === true)} /></div>
          <Link to={`/app/situs/${site.id}`} className="min-w-0 flex-1 space-y-1.5">
            <span className="flex items-center justify-between gap-2"><span className="truncate font-medium">{site.name}</span><SiteStatus site={site} /></span>
            <SiteLine site={site} />
            <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {site.wp && <span>WP {site.wp} · PHP {site.php} ·</span>}<span>{ago(site.last_sync_at)}</span>
              {!!site.updates && <Badge variant="warning">{site.updates} pembaruan</Badge>}<ClientBadge site={site} /><Tags tags={site.tags} />
            </span>
          </Link>
        </div>)}</div>
      </>}
    </>}
    {adding && <AddSiteDialog onClose={() => setAdding(false)} />}
  </div>
}

/** The address, or what went wrong. */
function SiteLine({ site }: { site: Site }) {
  return site.status === 'error' && site.error
    ? <span className="block truncate text-xs text-destructive">{site.error}</span>
    : <span className="block truncate text-xs text-muted-foreground">{site.url?.replace(/^https:\/\//, '') ?? 'Belum terhubung'}</span>
}

function Updates({ site }: { site: Site }) {
  return site.updates
    ? <Link to={`/app/situs/${site.id}#pembaruan`}><Badge variant="warning">{site.updates} pembaruan</Badge></Link>
    : <span className="text-xs text-muted-foreground">-</span>
}

const Tags = ({ tags }: { tags: string[] }) => <>{tags.map(tag => <Badge key={tag} variant="outline">{tag}</Badge>)}</>

const ClientBadge = ({ site }: { site: Site }) => site.client_name ? <Badge variant="secondary">{site.client_name}</Badge> : null

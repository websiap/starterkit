/** @jsxImportSource react */
import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, QrCode, Search } from 'lucide-react'
import { Link as RouterLink } from 'react-router-dom'
import type { Link } from '@/features/pintaslink/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { LinkFilters } from './LinkFilters'
import { QrImage } from './QrImage'
import { QrSheet } from './QrSheet'
import { API, useBase } from './shared'
import { number } from './StatsView'

const FACETS = ['state']
const EXTRA = ['tag', 'from', 'to']

export default function QrPage() {
  const { data, error, state, update, extra, setExtra } = useDataTable<Link>({ endpoint: `${API}/links`, facets: FACETS, defaultSort: '-created_at', extra: EXTRA })
  const [open, setOpen] = useState<Link | null>(null)
  const base = useBase()
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / state.size))
  const filtered = !!(state.q || extra.tag || extra.from)

  return <div className="space-y-6">
    <PageHeader title="QR Code" description="Setiap link punya satu QR. Pindaiannya dihitung terpisah dari klik." actions={<Button asChild><RouterLink to="/app/links?baru=1"><Plus />Link baru</RouterLink></Button>} />
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" className="pl-8" aria-label="Cari QR" placeholder="Cari judul, kode, tujuan…" defaultValue={state.q} onChange={(event) => update({ q: event.target.value })} />
      </div>
      <LinkFilters extra={extra} setExtra={setExtra} />
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {data?.items.length === 0 && <EmptyState icon={QrCode} title={filtered ? 'Tidak ada hasil yang cocok' : 'Belum ada QR'} description={filtered ? undefined : 'Buat link, dan QR-nya langsung siap diunduh.'} />}
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
      {!data && !error && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}
      {data?.items.map((link) => <button key={link.id} type="button" onClick={() => setOpen(link)}
        className="space-y-3 rounded-lg border bg-card p-3 text-left transition-colors outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
        <QrImage base={base} code={link.code} style={link.qr} className="w-full rounded" />
        <div className="min-w-0"><p className="truncate font-medium">{link.title}</p><p className="truncate text-sm text-muted-foreground">/{link.code} · {number.format(link.scans)} scan</p></div>
      </button>)}
    </div>
    {pages > 1 && <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
      <span aria-live="polite">Halaman {state.page} dari {pages}</span>
      <Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })}><ChevronLeft /></Button>
      <Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={state.page >= pages} onClick={() => update({ page: state.page + 1 })}><ChevronRight /></Button>
    </div>}
    {open && <QrSheet key={open.id} link={open} onClose={() => setOpen(null)} />}
  </div>
}

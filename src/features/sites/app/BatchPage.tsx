/** @jsxImportSource react */
import { useEffect, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleDashed, CircleHelp, CircleSlash, CircleX, Loader } from 'lucide-react'
import { toast } from 'sonner'
import { UPDATE_KIND_LABEL, type Batch, type BatchItem, type BatchItemStatus } from '@/features/sites/contract'
import { Button } from '@/ui/components/button'
import { PageHeader } from '@/ui/page'
import { RequestError } from '@/ui/shared'
import { formatDateTime } from './format'

// SPEC section 7: a batch's progress per site and item. The page may be closed; the Db alarm runs the jobs, and this
// page only reads their status every 3 seconds while something of the batch's sites is still waiting.

const STATUS: Record<BatchItemStatus, { label: string; icon: typeof CircleCheck; className: string }> = {
  queued: { label: 'Menunggu', icon: CircleDashed, className: 'text-muted-foreground' },
  running: { label: 'Berjalan', icon: Loader, className: 'animate-spin text-primary' },
  done: { label: 'Berhasil', icon: CircleCheck, className: 'text-success' },
  failed: { label: 'Gagal', icon: CircleX, className: 'text-destructive' },
  cancelled: { label: 'Dibatalkan', icon: CircleSlash, className: 'text-warning' },
  unknown: { label: 'Tidak diketahui', icon: CircleHelp, className: 'text-warning' },
}

const Icon = ({ status }: { status: BatchItemStatus }) => {
  const { icon: Glyph, className, label } = STATUS[status]
  return <Glyph aria-label={label} className={`size-4 shrink-0 ${className}`} />
}

/** A site's state from its items: running while any waits, done when all are, failed otherwise. */
function siteStatus(items: BatchItem[]): BatchItemStatus {
  if (items.some(item => item.status === 'running')) return 'running'
  if (items.every(item => item.status === 'queued')) return 'queued'
  if (items.some(item => item.status === 'queued')) return 'running'
  if (items.every(item => item.status === 'done')) return 'done'
  return items.some(item => item.status === 'unknown') && !items.some(item => item.status === 'failed' || item.status === 'cancelled') ? 'unknown' : 'failed'
}

const waiting = (batch: Batch) => batch.items.some(item => item.status === 'queued' || item.status === 'running') || batch.sites.some(site => site.busy)

export default function BatchPage() {
  const { id } = useParams()
  const { data: batch, error } = useQuery<Batch>({
    queryKey: [`/api/batches/${id}`],
    refetchInterval: (query) => query.state.data && waiting(query.state.data) ? 3_000 : false,
  })

  // Says once when the batch ends while the page is open.
  const running = useRef<boolean | null>(null)
  useEffect(() => {
    if (!batch) return
    const now = batch.items.some(item => item.status === 'queued' || item.status === 'running')
    if (running.current && !now) {
      const bad = batch.items.filter(item => item.status !== 'done').length
      if (bad) toast.error('Selesai, sebagian tidak berhasil.')
      else toast.success('Semua pembaruan berhasil.')
    }
    running.current = now
  }, [batch])

  if (error) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <h1 className="text-xl font-semibold">{error instanceof RequestError && error.status === 404 ? 'Tugas pembaruan tidak ditemukan.' : error.message}</h1>
    <Button variant="outline" asChild><Link to="/app/pembaruan">Kembali ke Pembaruan</Link></Button>
  </div>
  if (!batch) return <p role="status" className="text-sm text-muted-foreground">Memuat tugas…</p>

  const count = (status: BatchItemStatus) => batch.items.filter(item => item.status === status).length
  const finished = batch.items.length - count('queued') - count('running')
  const done = finished === batch.items.length

  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/pembaruan', label: 'Pembaruan' }} title="Tugas pembaruan"
      description={`Dimulai ${formatDateTime(batch.created_at)} oleh ${batch.actor}. ${done ? 'Selesai.' : 'Halaman ini boleh ditutup; pekerjaan tetap berjalan.'}`} />

    <div className="space-y-2 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{finished} dari {batch.items.length} item</span>
        <span className="flex flex-wrap gap-3 text-muted-foreground">{(['done', 'failed', 'cancelled', 'unknown'] as const).map(status => count(status)
          ? <span key={status} className="inline-flex items-center gap-1"><Icon status={status} />{count(status)} {STATUS[status].label.toLowerCase()}</span> : null)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={batch.items.length} aria-valuenow={finished}>
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round(finished / batch.items.length * 100)}%` }} />
      </div>
      {count('unknown') > 0 && <p className="text-xs text-muted-foreground">Hasil yang tidak diketahui dipastikan oleh sinkronisasi berikutnya situs itu.</p>}
    </div>

    <div className="grid items-start gap-4 lg:grid-cols-2">{batch.sites.map(site => {
      const items = batch.items.filter(item => item.site === site.id)
      const status = siteStatus(items)
      return <section key={site.id} className="min-w-0 rounded-xl border bg-card">
        <div className="flex items-start gap-2 border-b px-4 py-3">
          <span className="pt-0.5"><Icon status={status} /></span>
          <span className="min-w-0 flex-1">
            <Link to={`/app/situs/${site.id}`} className="block truncate font-medium hover:text-primary">{site.name}</Link>
            {site.home && <span className={`block text-xs ${site.home === 'ok' ? 'text-muted-foreground' : 'text-warning'}`}>
              {site.home === 'ok' ? 'Beranda dicek sebelum pembaruan.' : 'Beranda sudah bermasalah sebelum pembaruan, jadi tidak ada yang dihentikan.'}</span>}
          </span>
        </div>
        <div className="divide-y">{items.map(item => <div key={item.id} className="flex gap-3 px-4 py-2 text-sm">
          <span className="pt-0.5"><Icon status={item.status} /></span>
          <span className="min-w-0 flex-1">
            <span className="block break-words">{item.name} <span className="text-muted-foreground">· {UPDATE_KIND_LABEL[item.kind]}</span></span>
            {item.held && <span className="block text-xs text-muted-foreground">Menunggu backup situs selesai.</span>}
            {item.error && <span className={`block text-xs ${item.status === 'failed' ? 'text-destructive' : 'text-warning'}`}>{item.error}</span>}
            {item.note && <span className="block text-xs text-warning">{item.note}</span>}
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{item.from ? `${item.from} → ${item.to}` : STATUS[item.status].label}</span>
        </div>)}</div>
        {status === 'failed' && <div className="border-t px-4 py-2 text-xs text-muted-foreground">
          Cek situs lewat <Link className="underline" to={`/app/situs/${site.id}`}>halaman situs</Link> atau WP Admin.
        </div>}
      </section>
    })}</div>
  </div>
}

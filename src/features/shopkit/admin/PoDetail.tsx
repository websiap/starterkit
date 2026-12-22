/** @jsxImportSource react */
// PO List > Rekap (`/admin/po/detail/PO-xxxxx`): what is filled in per product and by whom, how much of it is paid,
// and what staff do next: open payment, follow up, cancel what was not made, and finish.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { dateLabel, formatNumber } from '@/features/shopkit/format'
import { poCancellable, poEditable, poItemCancellable, poPhase, type PoRecap } from '@/features/shopkit/po'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { allowed } from '../access-client'
import { DownloadMenu } from './ExportMenu'
import { PoActionDialog, type PoDialog } from './PoActions'
import { PoBadge } from './PoList'
import { PoPartners } from './PoPartners'

const BACK = { to: '/admin/po/list', label: 'PO List' }
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function PoDetail() {
  const { code } = useParams()
  const base = `/api/admin/shopkit/po/${code}`, key = `${base}/lists`
  const client = useQueryClient()
  const { data, error } = useQuery<PoRecap>({ queryKey: [key] })
  const [dialog, setDialog] = useState<PoDialog | null>(null)
  if (error) return <div className="space-y-6"><PageHeader title="Rekap PO" back={BACK} /><EmptyState title="Periode tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const { period, products, partners } = data
  const phase = poPhase(period, Date.now()), manage = allowed('po.manage')
  const total = partners.reduce((sum, p) => sum + p.total, 0), filled = partners.filter((p) => p.total > 0).length
  return <div className="space-y-6">
    <PageHeader title={period.name} back={BACK} description={`${formatNumber(filled)} reseller, ${formatNumber(total)} barang.${period.closesAt === null ? '' : ` Pengisian ${phase === 'open' || phase === 'scheduled' ? 'ditutup' : 'sampai'} ${date.format(period.closesAt)}.`}`}
      actions={<><PoBadge phase={phase} />
        {manage && phase === 'closed' && <Button onClick={() => setDialog({ kind: 'pay' })}>Buka pembayaran</Button>}
        {manage && phase === 'payment' && <><Button variant="outline" onClick={() => setDialog({ kind: 'pay' })}>Ubah batas bayar</Button><Button onClick={() => setDialog({ kind: 'finish' })}>Selesaikan</Button></>}
        {partners.length > 0 && <DownloadMenu href={`${base}/export`} />}
        <Button asChild variant="outline"><Link to={`/admin/po/edit/${period.code}`}>{manage && poEditable(phase) ? 'Edit periode' : 'Lihat periode'}</Link></Button></>} />
    {phase === 'closed' && <Alert><AlertDescription>Pengisian sudah ditutup dan jumlahnya terkunci. Buka pembayaran saat barang hampir siap.</AlertDescription></Alert>}
    {phase === 'finished' && <Alert><AlertDescription>Periode ini sudah selesai{period.finishedAt && ` ${date.format(period.finishedAt)}`}. Refund setelah ini tetap ikut dihitung.</AlertDescription></Alert>}
    {phase === 'cancelled' && <Alert variant="destructive"><AlertDescription>Dibatalkan: {period.cancelReason}</AlertDescription></Alert>}
    {(phase === 'payment' || phase === 'finished') && <Progress recap={data} />}
    <section className="space-y-3"><h2 className="font-semibold">Jumlah per produk</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{products.map((p) => <li key={p.code} className="space-y-1.5 rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">{p.name}</p>
        <p><span className="text-2xl font-semibold tabular-nums">{formatNumber(p.filled)}</span> <span className="text-sm text-muted-foreground">{p.quota === null ? 'tanpa kuota' : `dari kuota ${formatNumber(p.quota)}`}</span></p>
        {p.quota !== null && <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, (p.filled / p.quota) * 100)}%` }} /></div>}
        {p.cancelReason === null && (phase === 'payment' || phase === 'finished') && <p className="text-sm">{formatNumber(p.paid)} lunas</p>}
        {p.wanted > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Masih dibutuhkan {formatNumber(p.wanted)} lagi</p>}
        {p.cancelReason !== null ? <p className="text-sm text-destructive">Dibatalkan toko: {p.cancelReason}</p>
          : manage && poItemCancellable(phase) && products.filter((x) => x.cancelReason === null).length > 1 && <Button size="sm" variant="ghost" className="-ml-3 text-destructive hover:text-destructive" onClick={() => setDialog({ kind: 'cancel_item', code: p.code, name: p.name })}>Batalkan produk</Button>}
      </li>)}</ul></section>
    <PoPartners period={period} phase={phase} partners={partners} onSave={async (path, body, message) => {
      client.setQueryData([key], await request<PoRecap>(`${base}/${path}`, 'POST', body)); toast.success(message)
    }} />
    {manage && poCancellable(phase) && <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDialog({ kind: 'cancel' })}>Batalkan periode</Button>}
    {dialog && <PoActionDialog dialog={dialog} recap={data} onClose={() => setDialog(null)} onDone={async (message) => { await client.invalidateQueries({ queryKey: [key] }); toast.success(message) }} />}
  </div>
}

/** How much of the commitment is paid, in unpaid orders, or not checked out; products the store cancelled left out. */
function Progress({ recap: { period, partners } }: { recap: PoRecap }) {
  const sum = (key: 'due' | 'paid' | 'refunded' | 'waiting' | 'left') => partners.reduce((n, p) => n + p.progress[key], 0)
  const due = sum('due'), refunded = sum('refunded'), overdue = partners.filter((p) => p.overdue).length
  const parts = [['Lunas', sum('paid'), 'bg-primary'], ['Menunggu pembayaran', sum('waiting'), 'bg-amber-400'], ['Belum checkout', sum('left'), 'bg-muted-foreground/30'],
    ...(refunded ? [['Direfund', refunded, 'bg-destructive/60']] : [])] as [string, number, string][]
  return <section className="space-y-3 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-semibold">Pembayaran</h2>
      {period.payUntil && <p className="text-sm text-muted-foreground">Batas bayar {dateLabel(period.payUntil)}</p>}</div>
    {due > 0 && <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>{parts.filter(([, n]) => n > 0).map(([label, n, color]) => <div key={label} className={color} style={{ width: `${(n / due) * 100}%` }} />)}</div>}
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">{parts.map(([label, n, color]) => <div key={label} className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${color}`} aria-hidden />
      <dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{formatNumber(n)}{due > 0 && ` (${Math.round((n / due) * 100)}%)`}</dd></div>)}</dl>
    {overdue > 0 && <p className="text-sm font-medium text-destructive">{formatNumber(overdue)} reseller bisa ditindak: lewat {period.graceDays} hari dari batas bayar.</p>}
  </section>
}

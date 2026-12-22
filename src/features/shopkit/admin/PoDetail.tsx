/** @jsxImportSource react */
// PO List > Rekap (`/admin/po/detail/PO-xxxxx`): what is filled in per product, each reseller's list with its history,
// and taking some off a list while it is open.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ChevronDown, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { dateLabel, formatNumber } from '@/features/shopkit/format'
import { PO_LIMITS, poEditable, poPhase, type PoPartner, type PoRecap } from '@/features/shopkit/po'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { allowed } from '../access-client'
import { Field } from './fields'
import { NumberInput } from './NumberInput'
import { PoBadge } from './PoList'

const BACK = { to: '/admin/po/list', label: 'PO List' }
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
type Reduction = { partner: PoPartner; entry: PoPartner['entries'][number] }

export default function PoDetail() {
  const { code } = useParams()
  const key = `/api/admin/shopkit/po/${code}/lists`
  const client = useQueryClient()
  const { data, error } = useQuery<PoRecap>({ queryKey: [key] })
  const [reducing, setReducing] = useState<Reduction | null>(null)
  const [paying, setPaying] = useState(false)
  if (error) return <div className="space-y-6"><PageHeader title="Rekap PO" back={BACK} /><EmptyState title="Periode tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const { period, products, partners } = data
  const phase = poPhase(period, Date.now())
  const total = partners.reduce((sum, p) => sum + p.total, 0), filled = partners.filter((p) => p.total > 0).length
  return <div className="space-y-6">
    <PageHeader title={period.name} back={BACK} description={`${formatNumber(filled)} reseller, ${formatNumber(total)} barang.${period.closesAt === null ? '' : ` Pengisian ${phase === 'open' || phase === 'scheduled' ? 'ditutup' : 'sampai'} ${date.format(period.closesAt)}.`}`}
      actions={<><PoBadge phase={phase} />{allowed('po.manage') && (phase === 'closed' || phase === 'payment') && <Button variant={phase === 'closed' ? 'default' : 'outline'} onClick={() => setPaying(true)}>{phase === 'closed' ? 'Buka pembayaran' : 'Ubah batas bayar'}</Button>}<Button asChild variant="outline"><Link to={`/admin/po/edit/${period.code}`}>{allowed('po.manage') && poEditable(phase) ? 'Edit periode' : 'Lihat periode'}</Link></Button></>} />
    {phase === 'payment' && period.payUntil && <Alert><AlertDescription>Pembayaran dibuka. Reseller bisa checkout sampai {dateLabel(period.payUntil)} berakhir.</AlertDescription></Alert>}
    {phase === 'closed' && <Alert><AlertDescription>Pengisian sudah ditutup dan jumlahnya terkunci. Buka pembayaran saat barang hampir siap.</AlertDescription></Alert>}
    {phase === 'cancelled' && <Alert variant="destructive"><AlertDescription>Dibatalkan: {period.cancelReason}</AlertDescription></Alert>}
    <section className="space-y-3"><h2 className="font-semibold">Jumlah per produk</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{products.map((p) => <li key={p.code} className="space-y-1.5 rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">{p.name}</p>
        <p><span className="text-2xl font-semibold tabular-nums">{formatNumber(p.filled)}</span> <span className="text-sm text-muted-foreground">{p.quota === null ? 'tanpa kuota' : `dari kuota ${formatNumber(p.quota)}`}</span></p>
        {p.quota !== null && <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, (p.filled / p.quota) * 100)}%` }} /></div>}
        {p.wanted > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Masih dibutuhkan {formatNumber(p.wanted)} lagi</p>}
      </li>)}</ul></section>
    <section className="space-y-3"><h2 className="font-semibold">Reseller</h2>
      {partners.length === 0 && <EmptyState title="Belum ada yang mengisi" description={phase === 'draft' ? 'Terbitkan periode ini supaya reseller bisa mengisi.' : 'Komitmen reseller akan muncul di sini.'} />}
      <ul className="divide-y rounded-xl border bg-card">{partners.map((p) => <li key={p.id}><details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-4 hover:bg-muted/50"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="text-sm text-muted-foreground">{p.group}</span></span>
          <span className="font-semibold tabular-nums">{formatNumber(p.total)}</span><ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
        <div className="space-y-4 border-t p-4 text-sm">
          <ul className="divide-y">{p.entries.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">{e.name}{e.variant && <span className="text-muted-foreground"> · {e.variant}</span>}{e.wanted > 0 && <span className="block text-amber-700 dark:text-amber-400">Butuh {formatNumber(e.wanted)} lagi</span>}</span>
            <span className="flex shrink-0 items-center gap-3"><span className="font-medium tabular-nums">{formatNumber(e.qty)}</span>
              {phase === 'open' && allowed('po.lists') && e.qty > 0 && <Button size="sm" variant="outline" disabled={p.reducible === 0} onClick={() => setReducing({ partner: p, entry: e })}>Kurangi</Button>}</span></li>)}</ul>
          {phase === 'open' && <p className="text-muted-foreground">Bisa dikurangi {formatNumber(p.reducible)} lagi ({period.reducePercent}% dari total tertinggi {formatNumber(p.peak)}).</p>}
          {p.events.length > 0 && <div><p className="font-medium">Riwayat</p><ul className="mt-1 space-y-1 text-muted-foreground">{p.events.map((e, i) => <li key={i}>
            {date.format(e.at)} · {e.actor ?? 'Reseller'}: {e.label}, {formatNumber(e.from)} → {formatNumber(e.to)}{e.reason && ` (${e.reason})`}</li>)}</ul></div>}
          {p.customer && allowed('customer.view') && <Link className="inline-block text-primary hover:underline" to={`/admin/customer/${p.customer}/detail`}>Buka data pelanggan</Link>}
        </div></details></li>)}</ul></section>
    {paying && <PayDialog open={phase === 'payment'} until={period.payUntil ?? ''} onClose={() => setPaying(false)} onSave={async (payUntil) => {
      await request(`/api/admin/shopkit/po/${code}/action`, 'POST', { action: 'pay', payUntil })
      await client.invalidateQueries({ queryKey: [key] }); toast.success(phase === 'closed' ? 'Pembayaran dibuka.' : 'Batas bayar diubah.')
    }} />}
    {reducing && <ReduceDialog {...reducing} onClose={() => setReducing(null)} onSave={async (body) => {
      client.setQueryData([key], await request<PoRecap>(key, 'POST', body)); toast.success('Komitmen dikurangi.')
    }} />}
  </div>
}

const fieldErrors = (failure: unknown) => failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined

/** Opens payment with its final deadline, or moves the deadline. */
function PayDialog({ open, until, onClose, onSave }: { open: boolean; until: string; onClose: () => void; onSave: (payUntil: string) => Promise<void> }) {
  const [day, setDay] = useState(until)
  const [error, setError] = useState('')
  return <ConfirmDialog open onOpenChange={(o) => { if (!o) onClose() }} title={open ? 'Ubah batas bayar' : 'Buka pembayaran'} confirmLabel={open ? 'Simpan' : 'Buka pembayaran'}
    description={open ? 'Reseller yang belum checkout bisa membayar sampai tanggal ini.' : 'Reseller bisa langsung checkout dari List Komitmennya. Setelah dibuka, pembayaran tidak bisa ditutup lagi selain lewat batas bayarnya.'}
    onConfirm={async () => {
      setError('')
      try { await onSave(day) } catch (failure) { const message = fieldErrors(failure)?.payUntil; if (!message) throw failure; setError(message); throw new Error(message) }
    }}>
    <Field id="pay-until" label="Batas bayar" error={error} hint="Berlaku sampai akhir hari itu."><Input id="pay-until" type="date" value={day} aria-invalid={!!error} onChange={(e) => setDay(e.target.value)} /></Field>
  </ConfirmDialog>
}

function ReduceDialog({ partner, entry, onClose, onSave }: Reduction & { onClose: () => void; onSave: (body: unknown) => Promise<void> }) {
  const [qty, setQty] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} title={`Kurangi komitmen ${partner.name}`} confirmLabel="Kurangi komitmen"
    description={`${entry.name}${entry.variant && `, ${entry.variant}`}: sekarang ${formatNumber(entry.qty)}. Paling banyak dikurangi ${formatNumber(partner.reducible)}.`}
    onConfirm={async () => {
      setErrors({})
      try { await onSave({ entryId: entry.id, from: entry.qty, qty: qty ?? -1, reason }) }
      catch (failure) {
        const fields = fieldErrors(failure)
        if (!fields) throw failure
        setErrors(fields)
        throw new Error('Periksa isian yang ditandai.')
      }
    }}>
    <div className="space-y-4">
      <Field id="reduce-qty" label="Jumlah baru" error={errors.qty}><NumberInput id="reduce-qty" value={qty} aria-invalid={!!errors.qty} onChange={setQty} /></Field>
      <Field id="reduce-reason" label="Alasan" error={errors.reason} hint="Terlihat oleh reseller di riwayat komitmennya."><Textarea id="reduce-reason" rows={2} maxLength={PO_LIMITS.reason} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </div>
  </ConfirmDialog>
}

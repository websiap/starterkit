/** @jsxImportSource react */
// A PO List period's resellers: each one's list, orders, payment state, and history, with what staff may do about it.
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { dateLabel, formatNumber } from '@/features/shopkit/format'
import type { ResellerGroup } from '@/features/shopkit/customer'
import { ADMIN_PAYMENT_LABELS } from '@/features/shopkit/order'
import { PO_ACTION_LABELS, PO_LIMITS, PO_PAY_LABELS, poDeadline, type PoPartner, type PoPayStatus, type PoPeriod, type PoPhase } from '@/features/shopkit/po'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { allowed } from '../access-client'
import { Field, Select } from './fields'
import { NumberInput } from './NumberInput'
import { useFailures } from './PoActions'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const TONES: Record<PoPayStatus, string> = {
  paid: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200', waiting: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  partial: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200', none: 'bg-muted text-foreground',
}
type Acting = { partner: PoPartner; kind: 'extend' | 'act' } | { partner: PoPartner; kind: 'reduce'; entry: PoPartner['entries'][number] }
/** Sends a reduction (`lists`) or a follow-up (`follow`), and shows the recap that comes back. */
export type SavePartner = (path: 'lists' | 'follow', body: object, message: string) => Promise<void>
const FILTERS = ['all', 'overdue', 'none', 'waiting', 'partial', 'paid'] as const
type Filter = (typeof FILTERS)[number]
const shows = (filter: Filter, p: PoPartner) => filter === 'all' || (filter === 'overdue' ? p.overdue : p.status === filter)

export function PoPartners({ period, phase, partners, onSave }: { period: PoPeriod; phase: PoPhase; partners: PoPartner[]; onSave: SavePartner }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [acting, setActing] = useState<Acting | null>(null)
  const paying = phase === 'payment' || phase === 'finished'
  const shown = partners.filter((p) => shows(filter, p))
  const close = () => setActing(null)
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Reseller</h2>
      {paying && partners.length > 0 && <div className="w-56"><Select id="po-filter" value={filter} onChange={(v) => setFilter(v as Filter)} options={FILTERS.map((value) => ({
        value, label: `${value === 'all' ? 'Semua' : value === 'overdue' ? 'Bisa ditindak' : PO_PAY_LABELS[value]} (${formatNumber(partners.filter((p) => shows(value, p)).length)})` }))} /></div>}</div>
    {partners.length === 0 && <EmptyState title="Belum ada yang mengisi" description={phase === 'draft' ? 'Terbitkan periode ini supaya reseller bisa mengisi.' : 'Komitmen reseller akan muncul di sini.'} />}
    {partners.length > 0 && shown.length === 0 && <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Tidak ada reseller dengan status ini.</p>}
    {shown.length > 0 && <ul className="divide-y rounded-xl border bg-card">{shown.map((p) => <li key={p.id}><details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 hover:bg-muted/50">
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="text-sm text-muted-foreground">{p.group}</span>
          {paying && <span className="mt-1.5 flex flex-wrap gap-1.5">
            {p.status ? <Badge className={TONES[p.status]}>{PO_PAY_LABELS[p.status]}</Badge> : <Badge variant="outline">Tidak ada tagihan</Badge>}
            {p.overdue && <Badge variant="destructive">Bisa ditindak</Badge>}
            {p.action && <Badge variant="outline">{PO_ACTION_LABELS[p.action.kind]}</Badge>}
            {p.extended && p.status !== 'paid' && <Badge variant="outline">Sampai {dateLabel(p.extended)}</Badge>}</span>}</span>
        <span className="text-right font-semibold tabular-nums">{formatNumber(p.total)}{paying && <span className="block text-xs font-normal text-muted-foreground">{formatNumber(p.progress.paid)} lunas</span>}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
      <div className="space-y-4 border-t p-4 text-sm">
        <ul className="divide-y">{p.entries.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 py-2">
          <span className="min-w-0"><span className={e.cancelled ? 'line-through' : undefined}>{e.name}{e.variant && <span className="text-muted-foreground"> · {e.variant}</span>}</span>
            {e.cancelled && <span className="block text-destructive">Dibatalkan toko</span>}{e.wanted > 0 && <span className="block text-amber-700 dark:text-amber-400">Butuh {formatNumber(e.wanted)} lagi</span>}</span>
          <span className="flex shrink-0 items-center gap-3"><span className="text-right font-medium tabular-nums">{formatNumber(e.qty)}{paying && !e.cancelled && <span className="block text-xs font-normal text-muted-foreground">{formatNumber(e.paid)} lunas</span>}</span>
            {phase === 'open' && allowed('po.lists') && e.qty > 0 && <Button size="sm" variant="outline" disabled={p.reducible === 0} onClick={() => setActing({ kind: 'reduce', partner: p, entry: e })}>Kurangi</Button>}</span></li>)}</ul>
        {phase === 'open' && <p className="text-muted-foreground">Bisa dikurangi {formatNumber(p.reducible)} lagi ({period.reducePercent}% dari total tertinggi {formatNumber(p.peak)}).</p>}
        {p.orders.length > 0 && <div><p className="font-medium">Order</p><ul className="mt-1 space-y-1">{p.orders.map((o) => <li key={o.number} className="flex justify-between gap-3">
          {allowed('order.view') ? <Link className="text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(o.number)}`}>#{o.number}</Link> : <span>#{o.number}</span>}
          <span className="text-right text-muted-foreground">{formatNumber(o.qty)} barang · {ADMIN_PAYMENT_LABELS[o.status]}</span></li>)}</ul></div>}
        {p.action && <p className="rounded-lg bg-muted p-3"><span className="font-medium">{PO_ACTION_LABELS[p.action.kind]}</span> oleh {p.action.actor}, {date.format(p.action.at)}: {p.action.note}</p>}
        {allowed('po.lists') && p.status !== null && p.status !== 'paid' && (phase === 'payment' || p.late) && <div className="flex flex-wrap gap-2">
          {phase === 'payment' && <Button size="sm" variant="outline" onClick={() => setActing({ kind: 'extend', partner: p })}>Perpanjang batas bayar</Button>}
          {p.late && <Button size="sm" variant="outline" onClick={() => setActing({ kind: 'act', partner: p })}>Catat tindakan</Button>}</div>}
        {p.events.length > 0 && <div><p className="font-medium">Riwayat</p><ul className="mt-1 space-y-1 text-muted-foreground">{p.events.map((e, i) => <li key={i}>
          {date.format(e.at)} · {e.actor ?? 'Reseller'}: {e.label}{e.kind === 'qty' && `, ${formatNumber(e.from)} → ${formatNumber(e.to)}`}{e.reason && ` (${e.reason})`}</li>)}</ul></div>}
        {p.customer && allowed('customer.view') && <Link className="inline-block text-primary hover:underline" to={`/admin/customer/${p.customer}/detail`}>Buka data pelanggan</Link>}
      </div></details></li>)}</ul>}
    {acting?.kind === 'reduce' && <ReduceDialog partner={acting.partner} entry={acting.entry} onClose={close} onSave={onSave} />}
    {acting?.kind === 'extend' && <ExtendDialog partner={acting.partner} deadline={poDeadline(period.payUntil, acting.partner.extended)!} onClose={close} onSave={onSave} />}
    {acting?.kind === 'act' && <ActDialog partner={acting.partner} onClose={close} onSave={onSave} />}
  </section>
}

type DialogProps = { partner: PoPartner; onClose: () => void; onSave: SavePartner }
const dialogOf = (onClose: () => void) => ({ open: true, onOpenChange: (open: boolean) => { if (!open) onClose() } })

function ReduceDialog({ partner, entry, onClose, onSave }: DialogProps & { entry: PoPartner['entries'][number] }) {
  const [qty, setQty] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const { errors, run } = useFailures()
  return <ConfirmDialog {...dialogOf(onClose)} title={`Kurangi komitmen ${partner.name}`} confirmLabel="Kurangi komitmen"
    description={`${entry.name}${entry.variant && `, ${entry.variant}`}: sekarang ${formatNumber(entry.qty)}. Paling banyak dikurangi ${formatNumber(partner.reducible)}.`}
    onConfirm={() => run(() => onSave('lists', { entryId: entry.id, from: entry.qty, qty: qty ?? -1, reason }, 'Komitmen dikurangi.'))}>
    <div className="space-y-4">
      <Field id="reduce-qty" label="Jumlah baru" error={errors.qty}><NumberInput id="reduce-qty" value={qty} aria-invalid={!!errors.qty} onChange={setQty} /></Field>
      <Field id="reduce-reason" label="Alasan" error={errors.reason} hint="Terlihat oleh reseller di riwayat komitmennya."><Textarea id="reduce-reason" className="field-sizing-fixed" rows={2} maxLength={PO_LIMITS.reason} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </div>
  </ConfirmDialog>
}

function ExtendDialog({ partner, deadline, onClose, onSave }: DialogProps & { deadline: string }) {
  const [day, setDay] = useState('')
  const { errors, run } = useFailures()
  return <ConfirmDialog {...dialogOf(onClose)} title={`Perpanjang batas bayar ${partner.name}`} confirmLabel="Perpanjang"
    description={`Sekarang ${dateLabel(deadline)}. Hanya reseller ini yang bisa membayar sampai tanggal baru; di laporan tetap dihitung terlambat.`}
    onConfirm={() => run(() => onSave('follow', { memberId: partner.id, action: 'extend', payUntil: day }, 'Batas bayar diperpanjang.'))}>
    <Field id="extend-until" label="Batas bayar baru" error={errors.payUntil}><Input id="extend-until" type="date" value={day} aria-invalid={!!errors.payUntil} onChange={(e) => setDay(e.target.value)} /></Field>
  </ConfirmDialog>
}

function ActDialog({ partner, onClose, onSave }: DialogProps) {
  const [action, setAction] = useState<'warn' | 'move' | 'remove'>('warn')
  const [group, setGroup] = useState('')
  const [note, setNote] = useState('')
  const { errors, run } = useFailures()
  const groups = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'], enabled: action === 'move' })
  const option = (value: typeof action, label: string, hint: string): ReactNode => <label className="flex gap-2 text-sm">
    <input type="radio" name="po-act" className="mt-1 accent-primary" checked={action === value} onChange={() => setAction(value)} /><span>{label}<span className="block text-muted-foreground">{hint}</span></span></label>
  return <ConfirmDialog {...dialogOf(onClose)} title={`Tindakan untuk ${partner.name}`} confirmLabel="Simpan"
    description="Catatan ini hanya terlihat oleh staf. Sampaikan sendiri ke reseller."
    onConfirm={() => run(() => onSave('follow', { memberId: partner.id, action, note, ...(action === 'move' ? { groupId: Number(group) } : {}) }, 'Tindakan dicatat.'))}>
    <div className="space-y-4">
      <fieldset className="space-y-2"><legend className="sr-only">Tindakan</legend>
        {option('warn', 'Beri peringatan', 'Hanya dicatat; harga dan grupnya tetap.')}
        {allowed('customer.edit') && partner.customer && <>{option('move', 'Pindah ke grup lain', 'Harganya mengikuti grup baru mulai sekarang.')}
          {option('remove', 'Keluarkan dari grup', 'Harganya kembali ke harga biasa.')}</>}</fieldset>
      {action === 'move' && <Field id="act-group" label="Grup baru" error={errors.groupId}><Select id="act-group" value={group} invalid={!!errors.groupId} onChange={setGroup}
        options={[{ value: '', label: 'Pilih grup…' }, ...(groups.data ?? []).filter((g) => g.name !== partner.group).map((g) => ({ value: String(g.id), label: g.name }))]} /></Field>}
      <Field id="act-note" label="Catatan" error={errors.note}><Textarea id="act-note" className="field-sizing-fixed" rows={2} maxLength={PO_LIMITS.reason} value={note} aria-invalid={!!errors.note} onChange={(e) => setNote(e.target.value)} /></Field>
    </div>
  </ConfirmDialog>
}

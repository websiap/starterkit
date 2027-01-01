/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BadgePercent, Copy, Link2, Pencil, Plus, Shuffle, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { describePromo, type DiscountScope, type DiscountType, type PromoCode, type PromoInput, type TicketCategory } from '../contract'
import { EventWorkspace, useEvent } from './EventWorkspace'
import { errorMessage, formatDay, formatTime, toLocalInput, useCanManage } from './format'
import { CountInput, MoneyInput, rupiah } from './money'
import { FormDialog, useChanged } from './Unsaved'

/** `/app/acara/:id/promo` (SPEC: "Kode promo"): discounts and codes that open tickets shown only with a code. */
export default function PromoCodesPage() {
  return <EventWorkspace><PromoCodes /></EventWorkspace>
}

const copy = (text: string, done: string) => void navigator.clipboard.writeText(text).then(() => toast.success(done), () => toast.error('Gagal menyalin.'))

function PromoCodes() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data, error } = useQuery<PromoCode[]>({ queryKey: [`/api/acara/${event.id}/promo`] })
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const [editing, setEditing] = useState<PromoCode | 'new' | null>(null)
  const [removing, setRemoving] = useState<PromoCode | null>(null)
  const tickets = categories?.flatMap((c) => c.tickets) ?? []
  const names = new Map(tickets.map((t) => [t.id, t.name]))
  const url = (code: string) => `${location.origin}/acara/${event.slug}?promo=${encodeURIComponent(code)}`
  const add = canManage && <Button onClick={() => setEditing('new')}><Plus />Buat kode promo</Button>
  const now = new Date().toISOString()

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Kode promo</h2>
        <p className="text-sm text-muted-foreground">Beri diskon, atau buka tiket yang hanya tampil dengan kode. Bagikan kodenya atau tautan yang langsung memakainya.</p></div>
      {data && data.length > 0 && add}
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full rounded-xl" />}
    {data?.length === 0 && <EmptyState icon={BadgePercent} title="Belum ada kode promo" description="Misalnya EARLYBIRD untuk diskon 20%, atau kode khusus sponsor untuk membuka tiket undangan." action={add} />}
    {data && data.length > 0 && <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader><TableRow><TableHead>Kode</TableHead><TableHead className="hidden sm:table-cell">Diskon</TableHead><TableHead className="hidden sm:table-cell">Berlaku untuk</TableHead><TableHead className="hidden text-right sm:table-cell">Dipakai</TableHead><TableHead className="hidden sm:table-cell">Kedaluwarsa</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
        <TableBody>{data.map((promo) => {
          const expired = promo.expires_at !== null && promo.expires_at <= now
          const used = promo.max_uses !== null && promo.uses >= promo.max_uses
          const appliesTo = promo.ticket_type_ids ? promo.ticket_type_ids.map((id) => names.get(id) ?? 'Tiket dihapus').join(', ') : 'Semua tiket'
          const expiryLabel = promo.expires_at ? `${formatDay(promo.expires_at, event.timezone)} ${formatTime(promo.expires_at, event.timezone)}` : 'Tidak ada'
          return <TableRow key={promo.id}>
            <TableCell className="whitespace-normal">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <button type="button" className="break-all text-left font-mono font-medium hover:underline sm:break-normal" title="Salin kode" onClick={() => copy(promo.code, `Kode ${promo.code} disalin.`)}>{promo.code}</button>
                {(expired || used) && <Badge variant="secondary" className="sm:ml-2">{expired ? 'Kedaluwarsa' : 'Habis'}</Badge>}
              </div>
              <dl className="mt-2 grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs sm:hidden">
                <dt className="text-muted-foreground">Diskon</dt>
                <dd className="min-w-0 break-words">{describePromo(promo)}{promo.discount_total > 0 && <span className="block text-muted-foreground">{rupiah(promo.discount_total)} diberikan</span>}</dd>
                <dt className="text-muted-foreground">Berlaku untuk</dt>
                <dd className="min-w-0 break-words">{appliesTo}</dd>
                <dt className="text-muted-foreground">Dipakai</dt>
                <dd className="tabular-nums">{promo.uses}{promo.max_uses !== null ? ` / ${promo.max_uses}` : ''}</dd>
                <dt className="text-muted-foreground">Kedaluwarsa</dt>
                <dd className="min-w-0 break-words">{expiryLabel}</dd>
              </dl>
            </TableCell>
            <TableCell className="hidden whitespace-normal sm:table-cell">{describePromo(promo)}{promo.discount_total > 0 && <span className="block text-xs text-muted-foreground">{rupiah(promo.discount_total)} diberikan</span>}</TableCell>
            <TableCell className="hidden max-w-40 whitespace-normal sm:table-cell">{appliesTo}</TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">{promo.uses}{promo.max_uses !== null ? ` / ${promo.max_uses}` : ''}</TableCell>
            <TableCell className="hidden min-w-28 whitespace-normal sm:table-cell">{expiryLabel}</TableCell>
            <TableCell><RowActions label={`Aksi untuk ${promo.code}`} actions={[
              { label: 'Salin kode', icon: Copy, onSelect: () => copy(promo.code, `Kode ${promo.code} disalin.`) },
              { label: 'Salin tautan', icon: Link2, onSelect: () => copy(url(promo.code), 'Tautan disalin. Kode langsung terpakai saat dibuka.') },
              { label: 'Ubah', icon: Pencil, hidden: !canManage, onSelect: () => setEditing(promo) },
            ]} danger={canManage ? [{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(promo) }] : []} /></TableCell>
          </TableRow>
        })}</TableBody>
      </Table>
    </div>}
    {editing && <PromoDialog eventId={event.id} timezone={event.timezone} promo={editing === 'new' ? null : editing} tickets={tickets} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus kode ${removing?.code ?? ''}?`} description="Kode yang sudah dipakai tidak bisa dihapus; atur waktu kedaluwarsanya saja."
      onConfirm={async () => { if (removing) { await request(`/api/admin/acara/${event.id}/promo/${removing.id}`, 'DELETE'); toast.success('Kode promo dihapus.') } }} />
  </div>
}

const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('')

type Form = Omit<PromoInput, 'amount' | 'max_uses'> & { amount: number | null; max_uses: number | null; all: boolean }

function PromoDialog({ eventId, timezone, promo, tickets, onClose }: {
  eventId: number; timezone: Parameters<typeof toLocalInput>[1]; promo: PromoCode | null; tickets: { id: number; name: string; requires_promo: boolean }[]; onClose: () => void
}) {
  const [form, setForm] = useState<Form>(promo
    ? { code: promo.code, discount_type: promo.discount_type, discount_scope: promo.discount_scope, amount: promo.amount, ticket_type_ids: promo.ticket_type_ids, all: promo.ticket_type_ids === null,
      max_uses: promo.max_uses, expires_at: promo.expires_at ? toLocalInput(promo.expires_at, timezone) : null }
    : { code: '', discount_type: 'percent', discount_scope: 'per_ticket', amount: 10, ticket_type_ids: null, all: true, max_uses: null, expires_at: null })
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }))
  const chosen = form.ticket_type_ids ?? []
  const { all, ...rest } = form
  const body = { ...rest, amount: form.discount_type === 'none' ? 0 : form.amount, ticket_type_ids: all ? null : [...chosen].sort() }
  const dirty = useChanged(body)

  async function submit() {
    setBusy(true)
    try {
      await request(promo ? `/api/admin/acara/${eventId}/promo/${promo.id}` : `/api/admin/acara/${eventId}/promo`, promo ? 'PUT' : 'POST', body)
      toast.success('Kode promo disimpan.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }

  const choice = <T extends string>(value: T, current: T, label: string, onPick: (v: T) => void) =>
    <button type="button" aria-pressed={value === current} onClick={() => onPick(value)}
      className={cn('flex-1 rounded-md border px-3 py-2 text-sm', value === current ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-accent')}>{label}</button>

  return <FormDialog className="max-h-[90vh] overflow-y-auto" title={promo ? `Ubah ${promo.code}` : 'Kode promo baru'} description="Pembeli memasukkan kode di halaman acara, atau membuka tautan yang memakainya."
    dirty={dirty} busy={busy} onSubmit={submit} onClose={onClose}>
        <div className="space-y-2"><Label htmlFor="promo-code">Kode</Label>
          <div className="flex gap-2"><Input id="promo-code" required autoFocus maxLength={30} className="font-mono uppercase" placeholder="EARLYBIRD" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} />
            <Button type="button" variant="outline" onClick={() => set('code', randomCode())}><Shuffle />Acak</Button></div></div>
        <div className="space-y-2"><p className="text-sm font-medium">Jenis diskon</p>
          <div className="flex gap-2">{choice<DiscountType>('percent', form.discount_type, 'Persen', (v) => { set('discount_type', v); set('amount', 10) })}
            {choice<DiscountType>('fixed', form.discount_type, 'Nominal', (v) => { set('discount_type', v); set('amount', 10_000) })}
            {choice<DiscountType>('none', form.discount_type, 'Tanpa diskon', (v) => set('discount_type', v))}</div>
          {form.discount_type === 'none' && <p className="text-sm text-muted-foreground">Hanya membuka tiket yang diatur “Hanya tampil dengan kode promo”.</p>}
        </div>
        {form.discount_type === 'percent' && <div className="space-y-2"><Label htmlFor="promo-amount">Persen</Label>
          <div className="flex items-center gap-2"><CountInput id="promo-amount" className="w-24" value={form.amount} onChange={(v) => set('amount', v)} /><span className="text-sm text-muted-foreground">%</span></div></div>}
        {form.discount_type === 'fixed' && <div className="space-y-2"><Label htmlFor="promo-amount">Nominal</Label>
          <MoneyInput id="promo-amount" className="w-40" value={form.amount} onChange={(v) => set('amount', v)} />
          <div className="flex gap-2">{choice<DiscountScope>('per_ticket', form.discount_scope, 'Per tiket', (v) => set('discount_scope', v))}{choice<DiscountScope>('per_order', form.discount_scope, 'Sekali per pesanan', (v) => set('discount_scope', v))}</div></div>}
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Berlaku untuk</legend>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.all} onCheckedChange={(v) => set('all', v === true)} />Semua tiket</label>
          {!form.all && <div className="space-y-2 border-l-2 pl-4">{tickets.map((t) => <label key={t.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={chosen.includes(t.id)} onCheckedChange={(v) => set('ticket_type_ids', v === true ? [...chosen, t.id] : chosen.filter((id) => id !== t.id))} />
            {t.name}{t.requires_promo && <Badge variant="outline">Khusus promo</Badge>}</label>)}</div>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="promo-max">Batas pemakaian <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <CountInput id="promo-max" placeholder="Tanpa batas" value={form.max_uses} onChange={(v) => set('max_uses', v)} /></div>
          <div className="space-y-2"><Label htmlFor="promo-expires">Kedaluwarsa <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Input id="promo-expires" type="datetime-local" value={form.expires_at ?? ''} onChange={(e) => set('expires_at', e.target.value || null)} /></div>
        </div>
  </FormDialog>
}

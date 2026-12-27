/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { ChevronDown, Minus, Package, Plus, Ticket, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { describeRate } from '../../pricing'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { PRICE_TYPE_LABELS, type TaxFee, type EventDetail, type PriceType, type TicketCategory, type TicketInput, type TicketType } from '../../contract'
import { errorMessage, formatDay, formatTime, toLocalInput, useCanManage } from '../format'
import { CountInput, MoneyInput, rupiah } from '../money'
import { priceLabel } from './status'
import { parseLocal } from '../../contract'
import { toUtc } from '../../recurrence'
import { useUnsavedForm } from '../Unsaved'

const localToUtc = (local: string, event: EventDetail) => { const parts = parseLocal(local); return parts ? toUtc(parts.day, parts.time, event.timezone) : null }

const blank = (categoryId: number): TicketInput => ({
  category_id: categoryId, name: '', description: '', kind: 'ticket', price_type: 'paid', price: 0, min_donation: 0,
  quantity: null, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 10, sale_starts_at: null, sale_ends_at: null,
  hide_before_sale: false, hide_after_sale: false, hide_when_sold_out: false, show_remaining: false, collapsed: false,
  highlighted: false, highlight_note: '', hidden: false, requires_promo: false, paused: false, release_tiers_in_order: false, tiers: [],
})

function fromTicket(ticket: TicketType, event: EventDetail): TicketInput {
  const { id: _id, event_id: _event, sort: _sort, sold: _sold, ...rest } = ticket
  const local = (instant: string | null) => instant ? toLocalInput(instant, event.timezone) : null
  return { ...rest, sale_starts_at: local(ticket.sale_starts_at), sale_ends_at: local(ticket.sale_ends_at) }
}

/**
 * Hi.Events' ticket drawer: only the name is required. The essentials sit on top; everything else is a row that shows
 * its current value and opens on tap. A preview shows the ticket as buyers see it. Petugas read the same sheet with the
 * fields disabled and nothing to save.
 */
export function TicketSheet({ event, categories, ticket, categoryId, open, onOpenChange }: {
  event: EventDetail; categories: TicketCategory[]; ticket: TicketType | null; categoryId: number; open: boolean; onOpenChange: (open: boolean) => void
}) {
  const initial = ticket ? fromTicket(ticket, event) : blank(categoryId)
  const [form, setForm] = useState(initial)
  const [openRows, setOpenRows] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const set = <K extends keyof TicketInput>(key: K, value: TicketInput[K]) => setForm((f) => ({ ...f, [key]: value }))
  const toggle = (row: string) => setOpenRows((rows) => { const next = new Set(rows); if (next.has(row)) next.delete(row); else next.add(row); return next })
  const recurring = event.kind === 'recurring'
  const canManage = useCanManage()
  useUnsavedForm(dirty, busy)
  const { data: rules } = useQuery<TaxFee[]>({ queryKey: ['/api/pajak'] })
  // A new ticket gets the rules marked automatic unless the organizer picks its own.
  const chosen = form.tax_fee_ids ?? (rules ?? []).filter((r) => r.auto_add).map((r) => r.id)
  const chosenRules = (rules ?? []).filter((r) => chosen.includes(r.id))

  async function save() {
    setBusy(true)
    try {
      await request(ticket ? `/api/admin/acara/${event.id}/tiket/${ticket.id}` : `/api/admin/acara/${event.id}/tiket`, ticket ? 'PUT' : 'POST', form)
      toast.success(ticket ? 'Tiket disimpan.' : 'Tiket dibuat.')
      onOpenChange(false)
    } catch (failure) { toast.error(errorMessage(failure, 'Gagal menyimpan tiket.')) }
    finally { setBusy(false) }
  }

  const when = (local: string | null) => local ? local.replace('T', ' pukul ') : null
  const rows: { id: string; label: string; summary: string; body: ReactNode }[] = [
    { id: 'description', label: 'Deskripsi', summary: form.description ? form.description.slice(0, 50) + (form.description.length > 50 ? '…' : '') : 'Belum ada',
      body: <Textarea rows={3} maxLength={5000} value={form.description} placeholder="Apa yang didapat pemegang tiket ini?" onChange={(e) => set('description', e.target.value)} /> },
    { id: 'quantity', label: 'Jumlah tersedia', summary: form.quantity === null ? 'Tanpa batas' : `${form.quantity}${recurring ? form.quantity_scope === 'per_date' ? ' per tanggal' : ' untuk semua tanggal' : ''}`,
      body: <div className="space-y-3">
        <CountInput aria-label="Jumlah tersedia" placeholder="Kosongkan untuk tanpa batas" value={form.quantity} onChange={(v) => set('quantity', v)} />
        {recurring && <Select value={form.quantity_scope} onValueChange={(v) => set('quantity_scope', v as TicketInput['quantity_scope'])}>
          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="per_date">Per tanggal: berlaku untuk tiap jadwal</SelectItem><SelectItem value="total">Total: satu kuota untuk semua tanggal</SelectItem></SelectContent>
        </Select>}
        {recurring && <p className="text-xs text-muted-foreground">Tanggal yang punya kapasitas juga dibatasi olehnya. Atur pengecualian per tanggal di halaman Jadwal.</p>}
      </div> },
    { id: 'limits', label: 'Batas per pesanan', summary: `${form.min_per_order}–${form.max_per_order} per pesanan`,
      body: <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label htmlFor="min-order">Minimum</Label><CountInput id="min-order" value={form.min_per_order} onChange={(v) => set('min_per_order', v ?? 1)} /></div>
        <div className="space-y-1"><Label htmlFor="max-order">Maksimum</Label><CountInput id="max-order" value={form.max_per_order} onChange={(v) => set('max_per_order', v ?? 1)} /></div>
      </div> },
    { id: 'sale', label: 'Periode penjualan', summary: form.sale_starts_at || form.sale_ends_at ? [when(form.sale_starts_at) && `Mulai ${when(form.sale_starts_at)}`, when(form.sale_ends_at) && `sampai ${when(form.sale_ends_at)}`].filter(Boolean).join(', ') : 'Selalu tersedia',
      body: <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="sale-start">Mulai dijual</Label><Input id="sale-start" type="datetime-local" value={form.sale_starts_at ?? ''} onChange={(e) => set('sale_starts_at', e.target.value || null)} /></div>
          <div className="space-y-1"><Label htmlFor="sale-end">Berhenti dijual</Label><Input id="sale-end" type="datetime-local" value={form.sale_ends_at ?? ''} onChange={(e) => set('sale_ends_at', e.target.value || null)} /></div>
        </div>
        <Check label="Sembunyikan sebelum mulai dijual" checked={form.hide_before_sale} onChange={(v) => set('hide_before_sale', v)} />
        <Check label="Sembunyikan setelah penjualan berakhir" checked={form.hide_after_sale} onChange={(v) => set('hide_after_sale', v)} />
      </div> },
    { id: 'display', label: 'Di halaman acara', summary: [form.highlighted && 'Disorot', form.show_remaining && 'Tampilkan sisa', form.hide_when_sold_out && 'Sembunyi saat habis', form.collapsed && 'Diciutkan'].filter(Boolean).join(', ') || 'Tampilan biasa',
      body: <div className="space-y-3">
        <Check label="Tampilkan sisa kuota" checked={form.show_remaining} onChange={(v) => set('show_remaining', v)} />
        <Check label="Sembunyikan saat habis" checked={form.hide_when_sold_out} onChange={(v) => set('hide_when_sold_out', v)} />
        <Check label="Ciutkan saat halaman dibuka" checked={form.collapsed} onChange={(v) => set('collapsed', v)} />
        <Check label="Sorot tiket ini" hint="Diberi warna latar berbeda agar menonjol." checked={form.highlighted} onChange={(v) => set('highlighted', v)} />
        {form.highlighted && <Input aria-label="Pesan sorotan" maxLength={60} value={form.highlight_note} placeholder="Contoh: Paling laris, Hampir habis" onChange={(e) => set('highlight_note', e.target.value)} />}
      </div> },
    { id: 'access', label: 'Akses', summary: form.paused ? 'Penjualan dijeda' : form.hidden ? 'Disembunyikan' : form.requires_promo ? 'Hanya dengan kode promo' : 'Terbuka untuk semua',
      body: <div className="space-y-3">
        <Check label="Sembunyikan dari pembeli" hint="Tiket tidak tampil di halaman acara." checked={form.hidden} onChange={(v) => set('hidden', v)} />
        <Check label="Hanya tampil dengan kode promo" hint="Buka dengan kode promo tanpa diskon atau dengan diskon." checked={form.requires_promo} onChange={(v) => set('requires_promo', v)} />
        <Check label="Jeda penjualan" hint="Tetap tampil, tetapi tidak bisa dibeli." checked={form.paused} onChange={(v) => set('paused', v)} />
      </div> },
    { id: 'taxes', label: 'Pajak & biaya', summary: chosenRules.length ? chosenRules.map((r) => `${r.name} ${describeRate(r)}`).join(', ') : 'Tidak ada',
      body: !rules ? <p className="text-sm text-muted-foreground">Memuat…</p>
        : rules.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada pajak atau biaya.{canManage && <> Atur di <Link to="/admin/pajak" className="underline underline-offset-4">Penjualan › Pajak & biaya</Link>.</>}</p>
          : <div className="space-y-3">{rules.map((rule) => <Check key={rule.id} label={`${rule.name} (${describeRate(rule)}${rule.calculation === 'fixed' ? ' per unit' : ''})`}
            hint={rule.kind === 'tax' ? 'Pajak' : 'Biaya'} checked={chosen.includes(rule.id)}
            onChange={(v) => set('tax_fee_ids', v ? [...chosen, rule.id] : chosen.filter((id) => id !== rule.id))} />)}</div> },
  ]

  const content = <>
    <Preview event={event} form={form} canManage={canManage} />

    <fieldset disabled={!canManage} className="min-w-0 space-y-5">
      <div className="space-y-2">
        <Label htmlFor="ticket-name">Nama</Label>
        <Input id="ticket-name" required maxLength={100} autoFocus={!ticket} value={form.name} placeholder="Contoh: Reguler, VIP, Kaos acara" onChange={(e) => set('name', e.target.value)} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Jenis</Label>
          <Segmented value={form.kind} onChange={(v) => set('kind', v)} options={[
            { value: 'ticket', label: 'Tiket', icon: Ticket, hint: 'Menerbitkan peserta' },
            { value: 'product', label: 'Produk', icon: Package, hint: 'Merch, parkir, dll.' },
          ]} />
        </div>
        <div className="space-y-2">
          <Label>Kategori</Label>
          <Select disabled={!canManage} value={String(form.category_id)} onValueChange={(v) => set('category_id', Number(v))}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{categories.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-3">
        <Label>Harga</Label>
        <Segmented value={form.price_type} onChange={(v) => set('price_type', v)} options={(Object.keys(PRICE_TYPE_LABELS) as PriceType[]).map((value) => ({ value, label: PRICE_TYPE_LABELS[value] }))} />
        {form.price_type === 'paid' && <MoneyInput aria-label="Harga" required value={form.price || null} onChange={(v) => set('price', v ?? 0)} />}
        {form.price_type === 'donation' && <div className="space-y-1"><Label htmlFor="min-donation" className="text-xs text-muted-foreground">Donasi minimum (boleh kosong)</Label><MoneyInput id="min-donation" value={form.min_donation || null} onChange={(v) => set('min_donation', v ?? 0)} /></div>}
        {form.price_type === 'tiered' && <TierEditor form={form} set={set} />}
      </div>
    </fieldset>

    <div className="divide-y rounded-lg border">
      {rows.map((row) => <div key={row.id}>
        <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-accent/50" aria-expanded={openRows.has(row.id)} onClick={() => toggle(row.id)}>
          <span className="text-sm font-medium">{row.label}</span>
          <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"><span className="truncate">{row.summary}</span><ChevronDown className={cn('size-4 shrink-0 transition-transform', openRows.has(row.id) && 'rotate-180')} /></span>
        </button>
        {openRows.has(row.id) && <fieldset disabled={!canManage} className="min-w-0 px-4 pb-4">{row.body}</fieldset>}
      </div>)}
    </div>
  </>

  if (!canManage) return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-2xl">
      <SheetHeader className="border-b pr-14"><SheetTitle>{form.name}</SheetTitle><SheetDescription>Hanya lihat: perubahan dilakukan oleh Pengelola.</SheetDescription></SheetHeader>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">{content}</div>
    </SheetContent>
  </Sheet>
  return <FormSheet open={open} onOpenChange={onOpenChange} wide dirty={dirty} busy={busy} onSubmit={() => void save()}
    title={ticket ? `Ubah ${ticket.name}` : 'Tiket atau produk baru'} description="Selain nama, semuanya punya nilai bawaan."
    submitLabel={ticket ? 'Simpan' : 'Buat'}>
    {content}
  </FormSheet>
}

function TierEditor({ form, set }: { form: TicketInput; set: <K extends keyof TicketInput>(key: K, value: TicketInput[K]) => void }) {
  const tiers = form.tiers
  const update = (index: number, patch: Partial<TicketInput['tiers'][number]>) => set('tiers', tiers.map((tier, i) => i === index ? { ...tier, ...patch } : tier))
  return <div className="space-y-3 rounded-lg border p-3">
    <p className="text-xs text-muted-foreground">Beberapa harga untuk tiket yang sama, misalnya Early bird lalu Normal. Kosongkan jumlah untuk tanpa batas.</p>
    {tiers.map((tier, index) => <div key={tier.id ?? `new-${index}`} className="grid grid-cols-[minmax(0,1fr)_8rem_6rem_auto] items-center gap-2">
      <Input aria-label={`Nama tingkat ${index + 1}`} maxLength={80} value={tier.name} placeholder={index === 0 ? 'Early bird' : 'Normal'} onChange={(e) => update(index, { name: e.target.value })} />
      <MoneyInput aria-label={`Harga tingkat ${index + 1}`} value={tier.price || null} onChange={(v) => update(index, { price: v ?? 0 })} />
      <CountInput aria-label={`Jumlah tingkat ${index + 1}`} placeholder="Jumlah" value={tier.quantity} onChange={(v) => update(index, { quantity: v })} />
      <Button type="button" variant="ghost" size="icon" aria-label={`Hapus tingkat ${index + 1}`} onClick={() => set('tiers', tiers.filter((_, i) => i !== index))}><Trash2 /></Button>
    </div>)}
    <Button type="button" variant="outline" size="sm" onClick={() => set('tiers', [...tiers, { name: '', price: 0, quantity: null, hidden: false }])}><Plus />Tambah tingkat</Button>
    <Check label="Rilis tingkat berurutan" hint="Tingkat berikutnya dibuka setelah tingkat sebelumnya habis. Setiap tingkat kecuali yang terakhir butuh jumlah." checked={form.release_tiers_in_order} onChange={(v) => set('release_tiers_in_order', v)} />
  </div>
}

/** The ticket as a buyer would see it on the event page. */
function Preview({ event, form, canManage }: { event: EventDetail; form: TicketInput; canManage: boolean }) {
  const startUtc = form.sale_starts_at ? localToUtc(form.sale_starts_at, event) : null
  const start = startUtc && Date.parse(startUtc) > Date.now() ? startUtc : null
  const label = priceLabel({ ...form, tiers: form.tiers })
  return <div className="space-y-2">
    <p className="text-xs font-medium text-muted-foreground">Pratinjau di halaman acara</p>
    <div className={cn('rounded-lg border p-4', form.highlighted && 'border-primary/40 bg-primary/5', (form.hidden || form.paused) && 'opacity-60')}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2"><p className="font-medium">{form.name || 'Nama tiket'}</p>{form.highlighted && form.highlight_note && <Badge>{form.highlight_note}</Badge>}</div>
          <p className="text-sm font-semibold">{form.price_type === 'tiered' && form.tiers[0] ? `${form.tiers[0].name || 'Tingkat 1'} · ${rupiah(form.tiers[0].price)}` : label}</p>
          {form.description && !form.collapsed && <p className="line-clamp-2 text-sm text-muted-foreground">{form.description}</p>}
          {form.show_remaining && form.quantity !== null && <p className="text-xs text-muted-foreground">Sisa {form.quantity}</p>}
          {start && <p className="text-xs text-muted-foreground">Mulai dijual {formatDay(start, event.timezone)}, {formatTime(start, event.timezone)}</p>}
          {form.paused && <p className="text-xs text-muted-foreground">Penjualan dijeda</p>}
        </div>
        {form.price_type === 'donation'
          ? <div className="w-28 shrink-0"><MoneyInput aria-label="Contoh donasi" disabled value={form.min_donation || null} onChange={() => {}} /></div>
          : <div className="flex shrink-0 items-center gap-1" aria-hidden><span className="flex size-8 items-center justify-center rounded-md border text-muted-foreground"><Minus className="size-4" /></span><span className="w-6 text-center text-sm">0</span><span className="flex size-8 items-center justify-center rounded-md border text-muted-foreground"><Plus className="size-4" /></span></div>}
      </div>
    </div>
    {canManage && event.status === 'live' && <p className="text-xs text-muted-foreground">Perubahan langsung terlihat oleh pembeli setelah disimpan.</p>}
  </div>
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (value: T) => void; options: { value: T; label: string; icon?: typeof Ticket; hint?: string }[] }) {
  return <div role="radiogroup" className={cn('grid gap-2', options.length > 2 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2')}>
    {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)}
      className={cn('flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left text-sm', value === option.value ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-accent')}>
      <span className="flex items-center gap-1.5">{option.icon && <option.icon className="size-4" />}{option.label}</span>
      {option.hint && <span className="text-xs font-normal text-muted-foreground">{option.hint}</span>}
    </button>)}
  </div>
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="flex cursor-pointer items-start gap-3">
    <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => onChange(v === true)} />
    <span className="space-y-0.5"><span className="block text-sm">{label}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
  </label>
}


/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, Minus, Plus } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import type { PublicCategory } from '../checkout'
import { openTiers, type PublicTicket } from '../availability'
import { describePromo, type PublicDate, type PublicEvent, type PublicPromo, type ReserveItem } from '../contract'
import { formatDay, formatShortDay, formatTime, rupiah } from '../format'
import { fromUtc, TIMEZONES } from '../recurrence'
import { api, checkoutUrl } from './api'
import { describeRate, promoDiscounts, totals, unitWithCharges } from '../pricing'

/** Quantities keyed by ticket id, or `ticket:tier` for a tier; donation amounts by ticket id. */
type Cart = { quantities: Record<string, number>; amounts: Record<number, number | null> }
const key = (ticketId: number, tierId?: number) => tierId === undefined ? String(ticketId) : `${ticketId}:${tierId}`

/** Step 1 (Hi.Events' ticket box): choose a date and time, then quantities; "Lanjut" reserves them. */
export function TicketBox({ event, preview }: { event: PublicEvent; preview: boolean }) {
  const [dateId, setDateId] = useState<number | null>(event.dates.length === 1 ? event.dates[0]!.id : null)
  const date = event.dates.find((d) => d.id === dateId) ?? null
  const promo = usePromo(event.slug)

  if (event.dates.length === 0) return <Box><p className="text-sm text-muted-foreground">Belum ada jadwal mendatang untuk acara ini.</p></Box>
  return <Box>
    {event.dates.length > 1 && <DatePicker event={event} selected={dateId} onSelect={setDateId} />}
    {date ? <Tickets key={date.id} event={event} date={date} preview={preview} promo={promo} /> : <p className="text-sm text-muted-foreground">Pilih tanggal untuk melihat tiket.</p>}
  </Box>
}

type PromoState = ReturnType<typeof usePromo>

/** The buyer's promo code: from `?promo=` on the link, or typed in. Checked with the server before it applies. */
function usePromo(slug: string) {
  const [applied, setApplied] = useState<PublicPromo | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const apply = useCallback(async (code: string) => {
    if (!code.trim()) return
    setBusy(true); setError('')
    try { setApplied(await api<PublicPromo>(`/api/publik/acara/${slug}/promo?kode=${encodeURIComponent(code.trim())}`)) }
    catch (e) { setApplied(null); setError((e as Error).message) }
    finally { setBusy(false) }
  }, [slug])
  useEffect(() => { const code = new URLSearchParams(location.search).get('promo'); if (code) void apply(code) }, [apply])
  return { applied, error, busy, apply, clear: () => { setApplied(null); setError('') } }
}

function PromoField({ state }: { state: PromoState }) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  if (state.applied) return <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
    <span><span className="font-mono font-medium">{state.applied.code}</span> · {describePromo(state.applied)}</span>
    <Button type="button" variant="ghost" size="sm" onClick={state.clear}>Hapus</Button>
  </div>
  if (!open && !state.error) return <button type="button" className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => setOpen(true)}>Punya kode promo?</button>
  return <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void state.apply(code) }}>
    <div className="flex gap-2">
      <input aria-label="Kode promo" className="h-9 min-w-0 flex-1 rounded-md border bg-transparent px-3 font-mono text-sm uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
        maxLength={30} placeholder="KODE" value={code} autoFocus onChange={(e) => setCode(e.target.value.toUpperCase())} />
      <Button type="submit" variant="outline" disabled={state.busy || !code.trim()}>Pakai</Button>
    </div>
    {state.error && <p className="text-sm text-destructive">{state.error}</p>}
  </form>
}

const Box = ({ children }: { children: ReactNode }) => <div className="space-y-5 rounded-xl border bg-background p-5 shadow-sm">{children}</div>

function DatePicker({ event, selected, onSelect }: { event: PublicEvent; selected: number | null; onSelect: (id: number) => void }) {
  const [all, setAll] = useState(false)
  const days = useMemo(() => {
    const map = new Map<string, PublicDate[]>()
    for (const date of event.dates) { const day = fromUtc(date.starts_at, event.timezone).day; map.set(day, [...(map.get(day) ?? []), date]) }
    return [...map]
  }, [event])
  const selectedDay = event.dates.find((d) => d.id === selected)
  const [day, setDay] = useState<string | null>(selectedDay ? fromUtc(selectedDay.starts_at, event.timezone).day : null)
  const sessions = days.find(([d]) => d === day)?.[1] ?? []
  const shown = all ? days : days.slice(0, 6)
  const today = fromUtc(new Date().toISOString(), event.timezone).day
  const tomorrow = fromUtc(new Date(Date.now() + 86_400_000).toISOString(), event.timezone).day

  const pickDay = (d: string, list: PublicDate[]) => { setDay(d); if (list.length === 1) onSelect(list[0]!.id) }
  return <div className="space-y-3">
    <p className="text-sm font-medium">Pilih tanggal</p>
    <div className="grid grid-cols-2 gap-2">
      {shown.map(([d, list]) => {
        const full = list.every((x) => x.remaining === 0)
        const label = d === today ? 'Hari ini' : d === tomorrow ? 'Besok' : formatShortDay(list[0]!.starts_at, event.timezone)
        return <button key={d} type="button" disabled={full} onClick={() => pickDay(d, list)} aria-pressed={day === d}
          className={cn('rounded-lg border px-3 py-2 text-left text-sm disabled:opacity-50', day === d ? 'border-primary bg-primary/5' : 'hover:bg-accent')}>
          <span className="block font-medium">{label}</span>
          <span className="block text-xs text-muted-foreground">{full ? 'Habis' : list.length > 1 ? `${list.length} sesi` : formatTime(list[0]!.starts_at, event.timezone)}</span>
        </button>
      })}
    </div>
    {days.length > 6 && <Button type="button" variant="ghost" size="sm" onClick={() => setAll(!all)}>{all ? 'Tampilkan lebih sedikit' : `Lihat semua ${days.length} tanggal`}<ChevronDown className={cn(all && 'rotate-180')} /></Button>}
    {sessions.length > 1 && <div className="space-y-2">
      <p className="text-sm font-medium">Pilih jam <span className="font-normal text-muted-foreground">({TIMEZONES[event.timezone].label})</span></p>
      <div className="flex flex-wrap gap-2">{sessions.map((s) => <button key={s.id} type="button" disabled={s.remaining === 0} onClick={() => onSelect(s.id)} aria-pressed={selected === s.id}
        className={cn('rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50', selected === s.id ? 'border-primary bg-primary/5' : 'hover:bg-accent')}>
        {formatTime(s.starts_at, event.timezone)}{s.label ? ` · ${s.label}` : ''}{s.remaining === 0 ? ' · Habis' : s.remaining !== null && s.remaining <= 10 ? ` · sisa ${s.remaining}` : ''}
      </button>)}</div>
    </div>}
  </div>
}

function Tickets({ event, date, preview, promo: promoState }: { event: PublicEvent; date: PublicDate; preview: boolean; promo: PromoState }) {
  const promo = promoState.applied
  const [categories, setCategories] = useState<PublicCategory[] | null>(null)
  const [error, setError] = useState('')
  const [cart, setCart] = useState<Cart>({ quantities: {}, amounts: {} })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<PublicCategory[]>(`/api/publik/acara/${event.slug}/tiket?tanggal=${date.id}${preview ? '&pratinjau' : ''}${promo ? `&promo=${encodeURIComponent(promo.code)}` : ''}`)
      .then(setCategories).catch((e: Error) => setError(e.message))
  }, [event.slug, date.id, preview, promo])

  const tickets = categories?.flatMap((c) => c.tickets) ?? []
  type Line = { ticket: PublicTicket; tier: PublicTicket['tiers'][number] | undefined; quantity: number; unit: number }
  const lines = tickets.flatMap((ticket): Line[] => ticket.price_type === 'tiered'
    ? ticket.tiers.map((tier) => ({ ticket, tier, quantity: cart.quantities[key(ticket.id, tier.id)] ?? 0, unit: tier.price }))
    : [{ ticket, tier: undefined, quantity: cart.quantities[key(ticket.id)] ?? 0, unit: ticket.price_type === 'donation' ? cart.amounts[ticket.id] ?? ticket.min_donation : ticket.price }])
    .filter((line) => line.quantity > 0)
  const discounts = promoDiscounts(lines.map((line) => ({ ticket_type_id: line.ticket.id, unit_price: line.unit, quantity: line.quantity })), promo)
  const amounts = totals(lines.map((line, i) => ({ unit_price: line.unit, quantity: line.quantity, discount: discounts[i], charges: line.ticket.charges })))
  const total = amounts.total
  const extra = amounts.tax + amounts.fee
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  const ticketCount = (ticket: PublicTicket) => lines.filter((l) => l.ticket.id === ticket.id).reduce((s, l) => s + l.quantity, 0)

  function change(ticket: PublicTicket, by: number, tierId?: number) {
    const k = key(ticket.id, tierId)
    const current = cart.quantities[k] ?? 0
    let next = Math.max(0, current + by)
    const others = ticketCount(ticket) - current
    const max = Math.min(ticket.max_per_order, ticket.remaining ?? Infinity) - others
    const tierLeft = tierId === undefined ? Infinity : ticket.tiers.find((t) => t.id === tierId)?.remaining ?? Infinity
    next = Math.min(next, max, tierLeft)
    if (by > 0 && current === 0 && next < ticket.min_per_order && others === 0) next = Math.min(ticket.min_per_order, max, tierLeft)
    if (by < 0 && others === 0 && next > 0 && next < ticket.min_per_order) next = 0
    setCart((c) => ({ ...c, quantities: { ...c.quantities, [k]: next } }))
  }

  async function reserve() {
    const items: ReserveItem[] = lines.map((line) => ({ ticket_type_id: line.ticket.id, quantity: line.quantity, ...(line.tier ? { tier_id: line.tier.id } : {}), ...(line.ticket.price_type === 'donation' ? { amount: line.unit } : {}) }))
    setBusy(true); setError('')
    try {
      const { code, token } = await api<{ code: string; token: string }>(`/api/publik/acara/${event.slug}/pesan`, 'POST', { date_id: date.id, items, ...(promo ? { promo_code: promo.code } : {}) })
      location.assign(checkoutUrl(code, token))
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  if (error && !categories) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
  if (!categories) return <div className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
  if (tickets.length === 0) return <p className="text-sm text-muted-foreground">Tidak ada tiket untuk tanggal ini.</p>

  return <div className="space-y-5">
    {event.dates.length > 1 && <p className="text-sm text-muted-foreground">{formatDay(date.starts_at, event.timezone)} · {formatTime(date.starts_at, event.timezone)} {TIMEZONES[event.timezone].label}{date.label ? ` · ${date.label}` : ''}</p>}
    {categories.map((category) => <section key={category.id} className="space-y-2">
      {categories.length > 1 && <div><h3 className="text-sm font-semibold">{category.name}</h3>{category.description && <p className="text-xs text-muted-foreground">{category.description}</p>}</div>}
      <ul className="space-y-2">{category.tickets.map((ticket) => <TicketRow key={ticket.id} ticket={ticket} event={event} cart={cart} change={change}
        setAmount={(amount) => setCart((c) => ({ ...c, amounts: { ...c.amounts, [ticket.id]: amount } }))} />)}</ul>
    </section>)}

    <PromoField state={promoState} />
    <div className="space-y-3 border-t pt-4">
      <div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">{count ? `${count} item` : 'Belum ada tiket dipilih'}</span><span className="font-semibold">{total === 0 && count ? 'Gratis' : rupiah(total)}</span></div>
      {amounts.discount > 0 && <p className="text-right text-xs text-success">Hemat {rupiah(amounts.discount)} dengan kode {promo?.code}</p>}
      {extra > 0 && <p className="text-right text-xs text-muted-foreground">Termasuk pajak & biaya {rupiah(extra)}</p>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button className="w-full" size="lg" disabled={!count || busy || preview} onClick={() => void reserve()}>{busy ? 'Memproses…' : 'Lanjut'}</Button>
      {preview && <p className="text-center text-xs text-muted-foreground">Pratinjau: pemesanan dibuka setelah acara dipublikasikan.</p>}
    </div>
  </div>
}

function TicketRow({ ticket, event, cart, change, setAmount }: {
  ticket: PublicTicket; event: PublicEvent; cart: Cart; change: (ticket: PublicTicket, by: number, tierId?: number) => void; setAmount: (amount: number | null) => void
}) {
  const [open, setOpen] = useState(!ticket.collapsed)
  const available = ticket.state === 'available'
  const message = { available: null, sold_out: 'Habis', paused: 'Penjualan dijeda', ended: 'Penjualan berakhir',
    not_started: ticket.sale_starts_at ? `Mulai dijual ${formatDay(ticket.sale_starts_at, event.timezone)}, ${formatTime(ticket.sale_starts_at, event.timezone)}` : 'Belum dijual' }[ticket.state]
  // With "harga termasuk pajak & biaya", prices show what one unit costs in the end.
  const inclusive = event.price_display === 'inclusive'
  const shown = (unit: number) => rupiah(inclusive ? unitWithCharges(unit, ticket.charges) : unit)
  const onSale = openTiers(ticket.tiers)
  const price = ticket.price_type === 'free' ? 'Gratis' : ticket.price_type === 'donation' ? (ticket.min_donation ? `Donasi, min. ${rupiah(ticket.min_donation)}` : 'Donasi bebas')
    : ticket.price_type === 'tiered' ? `Mulai ${shown(Math.min(...(onSale.length ? onSale : ticket.tiers).map((t) => t.price)))}` : shown(ticket.price)
  const chargeNote = ticket.charges.length > 0 && ticket.price_type !== 'free'
    ? inclusive ? 'Termasuk pajak & biaya' : `+ ${ticket.charges.map((c) => `${c.name} ${describeRate(c)}`).join(', ')}` : null

  return <li className={cn('rounded-lg border p-3', ticket.highlighted && 'border-primary/40 bg-primary/5', !available && 'opacity-70')}>
    <div className="flex items-start justify-between gap-3">
      <button type="button" className="min-w-0 space-y-0.5 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{ticket.name}</span>{ticket.highlighted && ticket.highlight_note && <Badge>{ticket.highlight_note}</Badge>}</span>
        <span className="block text-sm font-semibold">{price}</span>
        {chargeNote && <span className="block text-xs text-muted-foreground">{chargeNote}</span>}
        {ticket.show_remaining && ticket.remaining !== null && available && <span className="block text-xs text-muted-foreground">Sisa {ticket.remaining}</span>}
        {message && <span className="block text-xs text-muted-foreground">{message}</span>}
      </button>
      {available && ticket.price_type !== 'tiered' && <Stepper value={cart.quantities[key(ticket.id)] ?? 0} label={ticket.name} onChange={(by) => change(ticket, by)} />}
    </div>
    {open && ticket.description && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{ticket.description}</p>}
    {available && ticket.price_type === 'donation' && (cart.quantities[key(ticket.id)] ?? 0) > 0 && <label className="mt-3 flex items-center gap-2 text-sm">
      <span className="shrink-0 text-muted-foreground">Nominal per tiket</span>
      <span className="flex h-9 flex-1 items-center rounded-md border px-2"><span className="text-muted-foreground">Rp</span>
        <input inputMode="numeric" className="h-full w-full bg-transparent px-2 outline-none" value={cart.amounts[ticket.id] == null ? '' : new Intl.NumberFormat('id-ID').format(cart.amounts[ticket.id]!)}
          placeholder={new Intl.NumberFormat('id-ID').format(ticket.min_donation)} onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); setAmount(d ? Number(d) : null) }} /></span>
    </label>}
    {available && ticket.price_type === 'tiered' && <ul className="mt-3 space-y-2 border-t pt-3">{ticket.tiers.map((tier) => <li key={tier.id} className="flex items-center justify-between gap-3 text-sm">
      <span><span className="font-medium">{tier.name}</span> · {shown(tier.price)}{tier.state === 'sold_out' ? ' · Habis' : tier.state === 'locked' ? ' · Segera' : tier.remaining !== null && ticket.show_remaining ? ` · sisa ${tier.remaining}` : ''}</span>
      {tier.state === 'available' && <Stepper value={cart.quantities[key(ticket.id, tier.id)] ?? 0} label={`${ticket.name} ${tier.name}`} onChange={(by) => change(ticket, by, tier.id)} />}
    </li>)}</ul>}
  </li>
}

function Stepper({ value, label, onChange }: { value: number; label: string; onChange: (by: number) => void }) {
  return <div className="flex shrink-0 items-center gap-1">
    <Button type="button" variant="outline" size="icon" className="size-8" aria-label={`Kurangi ${label}`} disabled={value === 0} onClick={() => onChange(-1)}><Minus /></Button>
    <span className="w-7 text-center text-sm tabular-nums" aria-live="polite">{value}</span>
    <Button type="button" variant="outline" size="icon" className="size-8" aria-label={`Tambah ${label}`} onClick={() => onChange(1)}><Plus /></Button>
  </div>
}

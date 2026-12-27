/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Printer, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { toTsv } from '@/ui/paste/parse'
import { request, RequestError } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { BULK_MAX, type AttendeeInput, type BulkMode, type BulkPreview, type BulkResult, type EventDetail, type ManualPayment, type TicketCategory } from '../../contract'
import { errorMessage } from '../format'
import { MoneyInput, rupiah } from '../money'
import { DatePicker, PaymentPicker, useDateChoices } from './ManualOrderSheet'
import { readPeople } from './people'
import { useUnsavedForm } from '../Unsaved'

const MODES: { value: BulkMode; label: string; hint: string }[] = [
  { value: 'group', label: 'Satu rombongan', hint: 'Satu pesanan dan satu pembayaran. Semua tiket ada di satu tautan.' },
  { value: 'each', label: 'Masing-masing sendiri', hint: 'Satu pesanan per orang, dengan tautan tiketnya sendiri.' },
]
type Done = { mode: BulkMode; people: AttendeeInput[]; orders: BulkResult['orders'] }

/** Tambah massal: paste a list of people, check it, and give each a ticket. */
export function BulkOrderSheet({ event, onClose }: { event: EventDetail; onClose: () => void }) {
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const tickets = (categories ?? []).flatMap((c) => c.tickets).filter((t) => t.kind === 'ticket')
  const choices = useDateChoices(event)
  const [dateId, setDateId] = useState<number | null>(null)
  const date = dateId ?? choices[0]?.id ?? null
  const [ticketId, setTicketId] = useState<number | null>(null)
  const ticket = tickets.find((t) => t.id === ticketId) ?? (tickets.length === 1 ? tickets[0] : undefined)
  const [tierId, setTierId] = useState<number | null>(null)
  const [amount, setAmount] = useState<number | null>(null)
  const [mode, setMode] = useState<BulkMode>('group')
  const [buyer, setBuyer] = useState({ name: '', email: '', phone: '' })
  const [payment, setPayment] = useState<ManualPayment>('cash')
  const [notify, setNotify] = useState(false)
  const [text, setText] = useState('')
  /** Lines of the paste left out. */
  const [skipped, setSkipped] = useState<Set<number>>(new Set())
  const [preview, setPreview] = useState<{ data: BulkPreview | null; error: string }>({ data: null, error: '' })
  const [busy, setBusy] = useState(false)
  const [full, setFull] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)

  const dirty = !done && (text.trim() !== '' || buyer.name !== '')
  useUnsavedForm(dirty, busy)

  const people = useMemo(() => readPeople(text).filter((p) => !skipped.has(p.line)), [text, skipped])
  const broken = people.filter((p) => p.problem)
  const twice = useMemo(() => {
    const count = new Map<string, number>()
    for (const { name } of people) count.set(name.toLowerCase(), (count.get(name.toLowerCase()) ?? 0) + 1)
    return new Set([...count].filter(([name, n]) => name && n > 1).map(([name]) => name))
  }, [people])
  const needsTier = ticket?.price_type === 'tiered' && tierId === null
  const input = {
    date_id: date, mode, payment, buyer, notify, people: people.map(({ name, email, phone }) => ({ name, email, phone })),
    ticket: { ticket_type_id: ticket?.id, ...(ticket?.price_type === 'tiered' && tierId !== null ? { tier_id: tierId } : {}), ...(ticket?.price_type === 'donation' && amount !== null ? { amount } : {}) },
  }
  const ready = date !== null && !!ticket && !needsTier && people.length > 0 && people.length <= BULK_MAX && !broken.length
  // The preview does not depend on who buys; a made-up buyer lets it run before that part is filled in.
  const question = ready && !done ? JSON.stringify({ ...input, buyer: { name: '-', email: '', phone: '' } }) : ''
  useEffect(() => {
    setPreview({ data: null, error: '' })
    if (!question) return
    const abort = new AbortController()
    // Plain fetch: `request` would refetch every query after a POST.
    const timer = setTimeout(() => {
      fetch(`/api/admin/acara/${event.id}/pesanan/massal/pratinjau`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: question, signal: abort.signal })
        .then(async (response) => {
          const data = await response.json() as BulkPreview & { error?: string }
          setPreview(response.ok ? { data, error: '' } : { data: null, error: data.error ?? 'Daftar gagal diperiksa.' })
        })
        .catch(() => { if (!abort.signal.aborted) setPreview({ data: null, error: 'Daftar gagal diperiksa. Periksa koneksi Anda.' }) })
    }, 400)
    return () => { clearTimeout(timer); abort.abort() }
  }, [question, event.id])
  const registered = new Set(preview.data?.registered)
  const reachable = mode === 'group' ? (buyer.email ? 1 : 0) : people.filter((p) => p.email).length

  async function submit(override = false) {
    if (date === null) return toast.error('Pilih jadwal.')
    if (!ticket) return toast.error('Pilih tiket.')
    if (needsTier) return toast.error(`Pilih tingkat harga untuk ${ticket.name}.`)
    if (!people.length) return toast.error('Isi daftar nama.')
    if (people.length > BULK_MAX) return toast.error(`Maksimal ${BULK_MAX} nama sekali tambah. Bagi jadi beberapa kali.`)
    if (broken.length) return toast.error(`${broken.length} baris perlu diperbaiki atau dilewati.`)
    setBusy(true)
    try {
      const { orders } = await request<BulkResult>(`/api/admin/acara/${event.id}/pesanan/massal`, 'POST', { ...input, override })
      setDone({ mode, people: input.people, orders })
    } catch (failure) {
      if (failure instanceof RequestError && (failure.data as { full?: boolean }).full) setFull(failure.message)
      else toast.error(errorMessage(failure))
    } finally { setBusy(false) }
  }

  if (done) return <BulkDone event={event} done={done} onClose={onClose} />
  return <>
    <FormSheet open onOpenChange={(o) => { if (!o) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void submit()} wide
      title="Tambah massal" submitLabel={people.length ? `Buat ${people.length} tiket` : 'Buat tiket'}
      description="Tempel daftar nama, dan setiap orang mendapat satu tiket. Semua ditambahkan sekaligus, atau tidak sama sekali.">
      <DatePicker event={event} choices={choices} value={date} onChange={setDateId} />
      <div className="space-y-2"><Label htmlFor="bulk-ticket">Tiket</Label>
        {categories && tickets.length === 0 ? <Alert><AlertDescription>Acara ini belum punya tiket.</AlertDescription></Alert>
          : <Select value={ticket ? String(ticket.id) : ''} onValueChange={(v) => { setTicketId(Number(v)); setTierId(null); setAmount(null) }}>
            <SelectTrigger id="bulk-ticket" className="w-full"><SelectValue placeholder="Pilih tiket" /></SelectTrigger>
            <SelectContent>{tickets.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}{t.price_type === 'paid' ? ` · ${rupiah(t.price)}` : t.price_type === 'free' ? ' · Gratis' : ''}</SelectItem>)}</SelectContent>
          </Select>}
        {ticket?.price_type === 'tiered' && <Select value={tierId === null ? '' : String(tierId)} onValueChange={(v) => setTierId(Number(v))}>
          <SelectTrigger className="w-full" aria-label="Tingkat harga"><SelectValue placeholder="Pilih tingkat harga" /></SelectTrigger>
          <SelectContent>{ticket.tiers.filter((t) => t.id !== undefined).map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name} · {rupiah(t.price)}</SelectItem>)}</SelectContent>
        </Select>}
        {ticket?.price_type === 'donation' && payment !== 'free' && <MoneyInput aria-label="Donasi per tiket" placeholder={String(ticket.min_donation)} value={amount} onChange={setAmount} />}
      </div>

      <fieldset><legend className="mb-2 text-sm font-medium">Dibuat sebagai</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">{MODES.map((option) => <label key={option.value} className="flex items-start gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
          <input type="radio" name="bulk-mode" className="mt-1" checked={mode === option.value} onChange={() => setMode(option.value)} />
          <span><span className="block font-medium">{option.label}</span><span className="block text-xs text-muted-foreground">{option.hint}</span></span>
        </label>)}</div></fieldset>

      {mode === 'group' && <fieldset className="space-y-3"><legend className="mb-2 text-sm font-medium">Pemesan</legend>
        <div className="space-y-2"><Label htmlFor="bulk-buyer">Nama pemesan atau rombongan</Label><Input id="bulk-buyer" required maxLength={100} value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="bulk-email">Email (opsional)</Label><Input id="bulk-email" type="email" maxLength={200} value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="bulk-phone">WhatsApp (opsional)</Label><Input id="bulk-phone" inputMode="tel" placeholder="0812xxxxxxx" value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} /></div>
        </div></fieldset>}

      <div className="space-y-2"><Label htmlFor="bulk-people">Daftar nama</Label>
        <Textarea id="bulk-people" rows={7} spellCheck={false} placeholder={'Budi Santoso\nSari Dewi'} value={text} onChange={(e) => { setText(e.target.value); setSkipped(new Set()) }} />
        <p className="text-xs text-muted-foreground">Satu nama per baris, atau salin dari Excel/Google Sheets dengan kolom nama, email, dan WhatsApp. Maksimal {BULK_MAX} nama.</p>
      </div>

      {people.length > 0 && <section className="space-y-2" aria-label="Periksa daftar">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-medium">{people.length} orang</h3>
          {broken.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setSkipped(new Set([...skipped, ...broken.map((p) => p.line)]))}>Lewati {broken.length} baris bermasalah</Button>}</div>
        {people.length > BULK_MAX && <Alert variant="destructive"><AlertDescription>Maksimal {BULK_MAX} nama sekali tambah. Bagi jadi beberapa kali.</AlertDescription></Alert>}
        {preview.error && <Alert variant="destructive"><AlertDescription>{preview.error}</AlertDescription></Alert>}
        {preview.data?.full && <Alert><AlertDescription>{preview.data.full} Anda akan diminta memastikan sebelum melewati kuota.</AlertDescription></Alert>}
        <ol className="max-h-72 divide-y overflow-y-auto rounded-lg border">{people.slice(0, BULK_MAX).map((person, index) => {
          const note = person.problem ?? (registered.has(index) ? 'Nama ini sudah punya tiket di jadwal ini' : twice.has(person.name.toLowerCase()) ? 'Nama ini ada lebih dari sekali' : '')
          return <li key={person.line} className={cn('flex items-center gap-3 px-3 py-1.5 text-sm', person.problem && 'bg-destructive/10')}>
            <span className="w-7 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
            <span className="min-w-0 flex-1"><span className="block truncate">{person.name || '(tanpa nama)'}</span>
              {(person.email || person.phone) && <span className="block truncate text-xs text-muted-foreground">{[person.email, person.phone].filter(Boolean).join(' · ')}</span>}
              {note && <span className={cn('block text-xs', person.problem ? 'text-destructive' : 'text-warning')}>{note}</span>}</span>
            <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Lewati ${person.name || `baris ${person.line}`}`} onClick={() => setSkipped(new Set([...skipped, person.line]))}><X /></Button>
          </li>
        })}</ol>
      </section>}

      <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Pembayaran</legend>
        <PaymentPicker value={payment} onChange={setPayment} />
        {payment === 'unpaid' && <p className="text-sm text-muted-foreground">Tiket terbit sebagai belum lunas dan ditahan sampai jadwal selesai.{mode === 'each' && ' Setiap pesanan ditandai lunas sendiri-sendiri.'}</p>}
        <p className="flex justify-between border-t pt-2 text-sm font-semibold"><span>Total</span><span className="tabular-nums">{preview.data ? rupiah(preview.data.total) : '–'}</span></p>
      </fieldset>

      {event.mail_ready && <div className="flex items-start justify-between gap-3"><div><Label htmlFor="bulk-notify">{payment === 'unpaid' ? 'Kirim instruksi transfer lewat email' : 'Kirim tiket lewat email'}</Label>
        <p className="text-xs text-muted-foreground">{mode === 'group' ? 'Ke email pemesan.' : `Ke ${reachable} dari ${people.length} orang yang punya email.`}</p></div>
        <Switch id="bulk-notify" checked={notify} onCheckedChange={setNotify} /></div>}
    </FormSheet>
    <ConfirmDialog open={full !== null} onOpenChange={(o) => { if (!o) setFull(null) }} title="Kuota tidak cukup" confirmLabel="Tambahkan tetap (lewati kuota)"
      description={`${full ?? ''} Anda tetap bisa menambahkan semuanya; tindakan ini tercatat di riwayat pesanan.`} onConfirm={() => submit(true)} />
  </>
}

/** The links to hand out: one for the whole group, or one per person. */
function BulkDone({ event, done, onClose }: { event: EventDetail; done: Done; onClose: () => void }) {
  const link = (order: Done['orders'][number]) => `${location.origin}/pesanan/${order.code}?t=${encodeURIComponent(order.token)}`
  const print = (order: Done['orders'][number]) => `/pesanan/${order.code}/tiket/semua?t=${encodeURIComponent(order.token)}`
  const group = done.mode === 'group'
  async function copy(text: string, message: string) {
    try { await navigator.clipboard.writeText(text); toast.success(message) } catch { toast.error('Gagal menyalin.') }
  }
  const copyAll = () => group ? copy(link(done.orders[0]!), 'Tautan disalin.')
    : copy(toTsv([['Nama', 'Email', 'WhatsApp', 'Kode pesanan', 'Tautan'], ...done.orders.map((order, i) => [done.people[i]!.name, done.people[i]!.email, done.people[i]!.phone, order.code, link(order)])]), 'Daftar disalin. Tempel di Excel atau Google Sheets.')
  return <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-2xl">
      <SheetHeader className="border-b pr-14"><SheetTitle>{done.people.length} tiket dibuat</SheetTitle>
        <SheetDescription>{group ? `Semuanya di pesanan ${done.orders[0]!.code}. Tautannya membuka tiket semua orang, jadi kirim hanya ke pemesan.`
          : 'Setiap orang punya tautan sendiri. Salin daftarnya sekarang; nanti tautan hanya bisa dibuka satu per satu dari halaman Pesanan.'}</SheetDescription></SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex flex-wrap gap-2">
          <Button variant={group ? 'outline' : 'default'} onClick={() => void copyAll()}><Copy />{group ? 'Salin tautan' : 'Salin nama dan tautan'}</Button>
          {group && <Button asChild><a href={print(done.orders[0]!)} target="_blank" rel="noreferrer"><Printer />Cetak semua tiket</a></Button>}
        </div>
        <ol className="divide-y rounded-lg border">{done.people.map((person, i) => {
          const order = done.orders[i]
          return <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm"><span className="w-7 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{person.name}</span>
            {!group && order && <>
              {person.phone && <a className="underline underline-offset-4" target="_blank" rel="noreferrer" href={`https://wa.me/${person.phone}?text=${encodeURIComponent(`Halo ${person.name}, ini tiket Anda untuk ${event.title}:\n${link(order)}`)}`}>WhatsApp</a>}
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Salin tautan ${person.name}`} onClick={() => void copy(link(order), 'Tautan disalin.')}><Copy /></Button></>}
          </li>
        })}</ol>
      </div>
      <SheetFooter className="border-t"><Button onClick={onClose}>Selesai</Button></SheetFooter>
    </SheetContent>
  </Sheet>
}

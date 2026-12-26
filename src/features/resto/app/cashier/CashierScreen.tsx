/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Minus, MoreHorizontal, Pencil, Plus, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { queryClient, request } from '@/ui/shared'
import type { Bill, BillItem, MenuProduct, OutletModifier, RestoRole, ServiceType, Table } from '../../contract'
import { useMe } from '../ActiveOutlet'
import { today } from '../dates'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import { useFallbackInterval } from '../live'
import { useOperationKeys } from '../operationKey'
import BillSheet from './BillSheet'
import ChargeLines from './ChargeLines'
import DiscountDialog, { useCanDiscount } from './DiscountDialog'
import ChoiceDialog from './ChoiceDialog'
import { useCustomerScreen } from './customerScreen'
import PayDialog from './PayDialog'
import { useCurrentShift } from '../shift/ShiftDialogs'

// The one-screen cashier (SPEC "Cashier screen (rev 2)"): menu on the left, the current order on the right. The first
// tap creates the bill; Simpan sends it to the kitchen to be paid later, Bayar takes the money (and sends it).

const NONE = 'none'
const STATUS_WORDS: Partial<Record<BillItem['status'], string>> = { SENT: 'di dapur', IN_PREP: 'dibuat', READY: 'siap', DELIVERED: 'diantar' }
type Draft = { serviceType: ServiceType; tableId: number | null; customerName: string }
const EMPTY: Draft = { serviceType: 'DINE_IN', tableId: null, customerName: '' }

/** What a line adds: the product, its chosen modifiers, a quantity, and a note. */
export type LineInput = { productId: number; qty: number; modifierIds: number[]; note: string }

function Screen({ outletId, outletActive, role }: { outletId: number; outletActive: boolean; role: RestoRole }) {
  const base = `/api/resto/outlets/${outletId}`
  const poll = useFallbackInterval()
  const [params, setParams] = useSearchParams()
  const urlBillId = params.get('bill') ? Number(params.get('bill')) : null
  // The URL only changes once the navigation has loaded, seconds on a slow network. The order chosen here counts at
  // once, or a tap in between would start a second order, or add to the order just saved.
  const [target, setTarget] = useState<{ id: number | null } | null>(null)
  const billId = target ? target.id : urlBillId
  useEffect(() => setTarget(null), [urlBillId])
  const setBillId = (id: number | null) => {
    setTarget({ id })
    setParams((p) => { const next = new URLSearchParams(p); if (id) next.set('bill', String(id)); else next.delete('bill'); return next }, { replace: true })
  }
  const menu = useQuery<{ products: MenuProduct[] }>({ queryKey: [`${base}/menu`] })
  const mods = useQuery<{ modifiers: OutletModifier[] }>({ queryKey: [`${base}/modifiers`] })
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [`${base}/tables`] })
  const bill = useQuery<{ bill: Bill }>({ queryKey: [`${base}/bills/${billId}`], enabled: billId !== null, refetchInterval: poll })
  const current = billId !== null ? bill.data?.bill ?? null : null
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [search, setSearch] = useState('')
  const [naming, setNaming] = useState(false)
  const [tabling, setTabling] = useState(false)
  const [category, setCategory] = useState<number | 'all'>('all')
  const [choosing, setChoosing] = useState<MenuProduct | null>(null)
  const [editingNote, setEditingNote] = useState<BillItem | null>(null)
  const [paying, setPaying] = useState(false)
  const [discounting, setDiscounting] = useState(false)
  const discounts = useCanDiscount(outletId, role, current)
  const [detail, setDetail] = useState(false)
  const [busy, setBusy] = useState(false)
  const startKeys = useOperationKeys()
  const searchRef = useRef<HTMLInputElement>(null)

  const usable = (m: OutletModifier | undefined) => !!m && m.active && m.price !== null && m.available
  const products = useMemo(() => (menu.data?.products ?? []).filter((p) => p.productActive && p.entry?.published), [menu.data])
  const categories = useMemo(() => [...new Map(products.filter((p) => p.categoryId !== null).map((p) => [p.categoryId!, p.categoryName ?? ''])).entries()], [products])
  const shown = products.filter((p) => (category === 'all' || p.categoryId === category) && p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const counts = new Map<number, number>()
  for (const i of current?.items ?? []) if (i.status !== 'CANCELED' && i.status !== 'VOID') counts.set(i.productId, (counts.get(i.productId) ?? 0) + i.qty)
  const hasChoices = (p: MenuProduct) => p.modifiers.some((a) => usable(mods.data?.modifiers.find((m) => m.modifierId === a.modifierId)) || a.required)
  // Not while the chosen order is still loading: a tap then would start a second order instead of adding to it.
  const editable = billId === null || current?.status === 'OPEN'
  // Every change answers with the whole bill: showing it at once keeps the next tap from computing on the old quantity.
  const keep = (result: { bill: Bill }) => queryClient.setQueryData([`${base}/bills/${result.bill.id}`], { bill: result.bill })
  const sentAny = current?.items.some((i) => i.status !== 'ADDED' && i.status !== 'CANCELED') ?? false
  const fresh = current?.items.filter((i) => i.status === 'ADDED').length ?? 0
  const live = current?.items.filter((i) => i.status !== 'CANCELED' && i.status !== 'VOID').length ?? 0
  useEffect(() => { setNaming(false); setTabling(false) }, [billId]) // a new or other order starts with table and name folded away
  const customerScreen = useCustomerScreen(outletId)
  useEffect(() => { customerScreen.show(billId) }, [outletId, billId, customerScreen.screenId]) // eslint-disable-line react-hooks/exhaustive-deps
  const order: Draft = current ? { serviceType: current.serviceType, tableId: current.tableId, customerName: current.customerName } : draft
  const activeTables = tables.data?.tables.filter((t) => t.active) ?? []
  const tableable = order.serviceType === 'DINE_IN' && activeTables.length > 0
  const tableOpen = tableable && (tabling || order.tableId !== null)
  const nameOpen = naming || !!order.customerName

  async function run<T>(work: () => Promise<T>, failed: string): Promise<T | undefined> {
    setBusy(true)
    try { return await work() } catch (error) { void queryClient.invalidateQueries(); toast.error(error instanceof Error ? error.message : failed) } finally { setBusy(false) }
  }
  // The same product with the same extra choices and note, not yet sent to the kitchen, grows by qty; anything else is a new row.
  const sameLine = (line: LineInput) => {
    const wanted = [...line.modifierIds].sort((a, b) => a - b).join(',')
    return current?.items.find((i) => i.status === 'ADDED' && i.productId === line.productId && i.note === line.note.trim()
      && i.modifiers.map((m) => m.modifierId).sort((a, b) => a - b).join(',') === wanted)
  }
  const add = (line: LineInput) => run(async () => {
    const same = sameLine(line)
    if (current && same) { keep(await request(`${base}/bills/${current.id}/items/${same.id}`, 'PUT', { fromQty: same.qty, qty: same.qty + line.qty })); return }
    if (current) { keep(await request(`${base}/bills/${current.id}/items`, 'POST', line)); return }
    const order = { serviceType: draft.serviceType, tableId: draft.serviceType === 'DINE_IN' ? draft.tableId : null, customerName: draft.customerName.trim(), item: line }
    const result = await request<{ bill: Bill }>(`${base}/orders`, 'POST', { key: startKeys.for(order), ...order })
    startKeys.done()
    keep(result)
    setBillId(result.bill.id)
  }, 'Gagal menambah pesanan.')
  const tap = (p: MenuProduct) => {
    if (!editable || busy) return
    if (hasChoices(p)) setChoosing(p)
    else void add({ productId: p.productId, qty: 1, modifierIds: [], note: '' })
  }
  const step = (item: BillItem, delta: number) => run(async () => {
    keep(item.qty + delta <= 0
      ? await request(`${base}/bills/${current!.id}/items/${item.id}/cancel`, 'POST', { fromQty: item.qty })
      : await request(`${base}/bills/${current!.id}/items/${item.id}`, 'PUT', { fromQty: item.qty, qty: item.qty + delta }))
  }, 'Gagal mengubah jumlah.')
  const edit = (patch: Partial<Draft>) => {
    if (!current) { setDraft((d) => ({ ...d, ...patch, ...(patch.serviceType === 'TAKEAWAY' ? { tableId: null } : {}) })); return }
    void run(async () => keep(await request(`${base}/bills/${current.id}`, 'PUT', patch)), 'Gagal mengubah pesanan.')
  }
  const next = () => { setPaying(false); setBillId(null); setDraft(EMPTY); setSearch(''); searchRef.current?.focus() }
  const saveToKitchen = () => {
    if (!current || !fresh || busy) return
    void run(async () => {
      await request(`${base}/bills/${current.id}/save`, 'POST', {})
      toast.success(`${current.number} disimpan dan dikirim ke dapur.`)
      next()
    }, 'Gagal mengirim pesanan ke dapur.')
  }

  // Keyboard: "/" focuses the search, F9 opens payment.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)
      if (e.key === '/' && !typing) { e.preventDefault(); searchRef.current?.focus() }
      if (e.key === 'F9' && current?.status === 'OPEN' && live > 0) { e.preventDefault(); setPaying(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, live])

  const myShift = useCurrentShift(outletId).data?.recap?.shift
  const timeZone = useMe().data?.companies.flatMap((c) => c.outlets).find((o) => o.id === outletId)?.timezone
  const staleShift = myShift && myShift.businessDate < today(timeZone)
    ? new Date(`${myShift.businessDate}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short' }) : null
  const error = menu.error ?? mods.error ?? (billId !== null ? bill.error : null)

  return <div className="space-y-4">
    <h1 className="sr-only">Kasir</h1>
    {/* A shift left open from an earlier day: closing it keeps daily reports tidy. */}
    {staleShift && <Alert role="status" className="border-amber-500/50 bg-amber-500/10"><AlertDescription>Shift ini dibuka {staleShift}. Kalau sudah ganti hari, tutup dulu di <Link to={`/app/resto/o/${outletId}/shift`} className="font-medium underline underline-offset-4">rekap shift</Link> supaya laporan per hari rapi.</AlertDescription></Alert>}
    {!outletActive && <Alert role="status"><AlertDescription>Outlet ini nonaktif, jadi pesanan baru tidak bisa dibuat.</AlertDescription></Alert>}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}{billId !== null && bill.isError && <Button variant="link" className="h-auto p-0 pl-2" onClick={next}>Pesanan baru</Button>}</AlertDescription></Alert>}
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px]">
      <section className="space-y-3" aria-label="Menu">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input ref={searchRef} className="h-11 pr-10 pl-9" placeholder="Cari menu (tekan /)" aria-label="Cari menu" value={search} onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); tap(shown[0]) } }} />
          {search && <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1/2 size-9 -translate-y-1/2" aria-label="Hapus pencarian" onClick={() => { setSearch(''); searchRef.current?.focus() }}>
            <X className="size-4" />
          </Button>}
        </div>
        {categories.length > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="Kategori">
          <Button size="sm" variant={category === 'all' ? 'default' : 'outline'} aria-pressed={category === 'all'} onClick={() => setCategory('all')}>Semua</Button>
          {categories.map(([id, name]) => <Button key={id} size="sm" variant={category === id ? 'default' : 'outline'} aria-pressed={category === id} onClick={() => setCategory(id)}>{name}</Button>)}
        </div>}
        {menu.isPending && <Skeleton className="h-48 w-full" />}
        {menu.data && !products.length && <Alert role="status"><AlertDescription>Belum ada menu yang dijual di outlet ini. <Link className="underline" to={`/app/resto/o/${outletId}/menu`}>Atur menu</Link></AlertDescription></Alert>}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {shown.map((p, n) => {
            const out = !p.entry!.available
            const count = counts.get(p.productId)
            return <li key={p.productId}>
              <button type="button" disabled={out || !editable || busy || !outletActive} onClick={() => tap(p)}
                className={`relative flex h-full min-h-20 w-full flex-col justify-between rounded-lg border p-3 text-left transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 ${count ? 'border-primary bg-primary/5' : ''} ${n === 0 && search ? 'ring-2 ring-primary' : ''}`}>
                <span className="font-medium leading-tight">{p.name}</span>
                <span className="text-sm text-muted-foreground">{out ? 'Habis' : rupiah(p.entry!.price)}{hasChoices(p) ? ' · pilihan' : ''}</span>
                {count ? <Badge className="absolute right-2 top-2" aria-label={`${count} di pesanan`}>{count}</Badge> : null}
              </button>
            </li>
          })}
        </ul>
        {menu.data && products.length > 0 && !shown.length && <p className="text-sm text-muted-foreground">Tidak ada menu yang cocok.</p>}
      </section>

      <section id="order-panel" className="scroll-mt-16 space-y-3 rounded-lg border p-3 lg:sticky lg:top-4 lg:self-start" aria-label="Pesanan">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{current ? <span className="font-mono">{current.number}</span> : 'Pesanan baru'}</h2>
          <div className="flex gap-1">
            {current && <Button size="sm" variant="ghost" onClick={() => setDetail(true)}><MoreHorizontal />Lainnya</Button>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1" role="radiogroup" aria-label="Jenis layanan">
          {(['DINE_IN', 'TAKEAWAY'] as const).map((t) => <Button key={t} type="button" size="sm" role="radio" aria-checked={order.serviceType === t} variant={order.serviceType === t ? 'default' : 'ghost'}
            disabled={busy || !editable || sentAny} onClick={() => edit({ serviceType: t })}>{t === 'DINE_IN' ? 'Makan di sini' : 'Bawa pulang'}</Button>)}
        </div>
        {/* Table and customer name share one row and are often not needed: small links until the cashier wants them; a field stays open while it has a value. */}
        {(tableable || nameOpen || editable) && <div className="grid grid-cols-2 items-center gap-2">
          {tableable && (tableOpen ? <div><Label htmlFor="order-table" className="sr-only">Meja</Label>
            <Select value={order.tableId === null ? NONE : String(order.tableId)} disabled={busy || !editable} defaultOpen={tabling && order.tableId === null}
              onOpenChange={(open) => { if (!open && order.tableId === null) setTabling(false) }}
              onValueChange={(v) => { if (v === NONE) setTabling(false); edit({ tableId: v === NONE ? null : Number(v) }) }}>
              <SelectTrigger id="order-table" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Tanpa meja</SelectItem>{activeTables.map((t) => <SelectItem key={t.id} value={String(t.id)}>Meja {t.label}</SelectItem>)}</SelectContent>
            </Select></div>
            : editable && <Button type="button" variant="link" size="sm" className="h-9 justify-start px-0 text-muted-foreground" onClick={() => setTabling(true)}><Plus />Meja</Button>)}
          {nameOpen ? <div className={tableable ? '' : 'col-span-2'}><Label htmlFor="order-name" className="sr-only">Nama pelanggan</Label>
            <Input key={current?.id ?? 'draft'} id="order-name" maxLength={100} autoComplete="off" placeholder="Nama pelanggan" defaultValue={order.customerName} disabled={!editable} autoFocus={naming && !order.customerName}
              onChange={(e) => { if (!current) setDraft((d) => ({ ...d, customerName: e.target.value })) }}
              onBlur={(e) => { const name = e.target.value.trim(); if (current && name !== current.customerName) edit({ customerName: name }); if (!name) setNaming(false) }} /></div>
            : editable && <Button type="button" variant="link" size="sm" className="h-9 justify-start px-0 text-muted-foreground" onClick={() => setNaming(true)}><Plus />Nama pelanggan</Button>}
        </div>}
        {billId !== null && bill.isPending && <Skeleton className="h-20 w-full" />}
        {!current && billId === null && <p className="py-6 text-center text-sm text-muted-foreground">Ketuk menu<span className="max-lg:hidden"> di kiri</span> untuk mulai.</p>}
        {current && <ul className="divide-y">
          {current.items.filter((i) => i.status !== 'CANCELED').map((i) => {
            const canEditLine = i.status === 'ADDED' && current.status === 'OPEN'
            return <li key={i.id} className="flex items-start justify-between gap-2 py-2.5">
              <div className="min-w-0 flex-1">
                {canEditLine ? <button type="button" onClick={() => setEditingNote(i)} className="group block w-full text-left focus-visible:outline-2 focus-visible:outline-ring">
                  <div className="flex items-center gap-1.5 font-medium group-hover:underline">
                    <span className="truncate">{i.name}</span>
                    <Pencil className="size-3 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100" aria-hidden />
                  </div>
                  {(i.modifiers.length > 0 || i.note) && <div className="text-xs text-muted-foreground">{[...i.modifiers.map((m) => m.name), i.note].filter(Boolean).join(', ')}</div>}
                  <div className="text-xs text-muted-foreground tabular-nums">{rupiah(i.lineTotal)}{!i.note ? ' · tambah catatan' : ''}</div>
                </button> : <>
                  <div className={`font-medium ${i.status === 'VOID' ? 'line-through text-muted-foreground' : ''}`}>{i.name}</div>
                  {(i.modifiers.length > 0 || i.note) && <div className="text-xs text-muted-foreground">{[...i.modifiers.map((m) => m.name), i.note].filter(Boolean).join(', ')}</div>}
                  <div className="text-xs text-muted-foreground tabular-nums">{rupiah(i.lineTotal)}{STATUS_WORDS[i.status] ? ` · ${STATUS_WORDS[i.status]}` : ''}</div>
                </>}
              </div>
              {canEditLine ? <div className="flex shrink-0 items-center gap-1">
                <Button size="icon" variant="outline" className="size-9" aria-label={`Kurangi ${i.name}`} disabled={busy} onClick={() => void step(i, -1)}><Minus className="size-4" /></Button>
                <span className="w-6 text-center tabular-nums">{i.qty}</span>
                <Button size="icon" variant="outline" className="size-9" aria-label={`Tambah ${i.name}`} disabled={busy} onClick={() => void step(i, 1)}><Plus className="size-4" /></Button>
              </div> : <span className="shrink-0 tabular-nums">×{i.qty}</span>}
            </li>
          })}
        </ul>}
        {current && <ChargeLines charges={current.charges} rates={current.status === 'OPEN' ? current.rates : undefined} className="border-t pt-2" />}
        {current?.status === 'OPEN' && live > 0 && discounts.can && <Button type="button" variant="link" size="sm" className="h-9 justify-start px-0 text-muted-foreground" disabled={busy} onClick={() => setDiscounting(true)}>
          {current.discount ? `Ubah diskon · ${current.discount.reason}` : <><Plus />Diskon</>}
        </Button>}
        <div className="flex items-baseline justify-between border-t pt-2"><span className="text-muted-foreground">Total</span><span className="text-2xl font-semibold" aria-live="polite">{rupiah(current?.total ?? 0)}</span></div>
        {current && current.status !== 'OPEN' && <Alert role="status"><AlertDescription>{current.status === 'PAID' ? 'Pesanan ini sudah lunas.' : 'Pesanan ini dibatalkan.'}</AlertDescription></Alert>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-12" disabled={busy || !current || current.status !== 'OPEN' || !fresh} onClick={saveToKitchen} title="Kirim ke dapur, bayar nanti">
            {fresh > 0 ? `Simpan & kirim (${fresh})` : 'Simpan'}
          </Button>
          <Button className="h-12" disabled={busy || !current || current.status !== 'OPEN' || !live} onClick={() => setPaying(true)} title="F9">Bayar</Button>
        </div>
        <p className="text-xs text-muted-foreground">Simpan: kirim ke dapur, bayar nanti. Bayar: terima uang sekarang{fresh ? ' lalu kirim ke dapur' : ''}.</p>
      </section>
    </div>
    {current && <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-2 border-t bg-background p-3 lg:hidden">
      <a href="#order-panel" className="text-sm underline-offset-4 hover:underline">{live} item · {rupiah(current.total)}</a>
      <Button disabled={busy || current.status !== 'OPEN' || !live} onClick={() => setPaying(true)}>Bayar</Button>
    </div>}
    {discounting && current && <DiscountDialog outletId={outletId} bill={current} limit={discounts.limit} onSaved={keep} onClose={() => setDiscounting(false)} />}
    {choosing && mods.data && <ChoiceDialog product={choosing} modifiers={mods.data.modifiers} onClose={() => setChoosing(null)} onAdd={async (line) => { await add(line); setChoosing(null) }} />}
    {editingNote && current && <FormDialog title={`Catatan ${editingNote.name}`} description="Tambahkan catatan dapur atau ubah jumlah item sebelum dikirim." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setEditingNote(null)}
      onSubmit={async (data) => {
        keep(await request(`${base}/bills/${current.id}/items/${editingNote.id}`, 'PUT', { fromQty: editingNote.qty, qty: Number(data.get('qty')), note: String(data.get('note') ?? '').trim() }))
        toast.success('Catatan disimpan.')
        setEditingNote(null)
      }}>
      <div className="grid gap-2"><Label htmlFor="quick-item-note">Catatan (opsional)</Label><Input id="quick-item-note" name="note" maxLength={200} defaultValue={editingNote.note} placeholder="mis. Tidak pedas, tanpa daun bawang" autoComplete="off" autoFocus /></div>
      <div className="grid max-w-32 gap-2"><Label htmlFor="quick-item-qty">Jumlah</Label><Input id="quick-item-qty" name="qty" type="number" inputMode="numeric" required min={1} max={1000} step={1} defaultValue={editingNote.qty} /></div>
    </FormDialog>}
    {detail && current && <BillSheet outletId={outletId} billId={current.id} role={role} onClose={() => setDetail(false)} onCanceled={() => { setDetail(false); next() }} />}
    {paying && current && <PayDialog outletId={outletId} bill={current} onNext={next} onClose={() => setPaying(false)} />}
  </div>
}

/** The cashier's screen: menu and current order side by side. */
export default function CashierScreen() {
  return <OutletGate roles={['cashier']} denied="Hanya kasir, supervisor, dan admin perusahaan yang dapat membuka layar kasir.">
    {({ outletId, outlet }) => <Screen outletId={outletId} outletActive={outlet.active} role={outlet.role} />}
  </OutletGate>
}

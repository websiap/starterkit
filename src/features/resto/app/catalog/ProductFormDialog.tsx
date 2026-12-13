/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { Category, Modifier, ProductFormData, ProductModifier } from '../../contract'
import MoneyInput from '../MoneyInput'

const NONE = 'none', READY = 'ready'
type Row = { outletId: number; sell: boolean; special: string; kitchen: string; available: boolean }
type Draft = { name: string; description: string; categoryId: string; price: string; rows: Row[]; choices: ProductModifier[] }

/** The most common published price, shown as the shared price; outlets with another price show it as "harga khusus". */
function draftOf(data: ProductFormData): Draft {
  const outlets = data.outlets.filter(o => o.active || o.entry?.published)
  const prices = outlets.flatMap(o => o.entry?.published ? [o.entry.price] : [])
  const shared = prices.sort((a, b) => prices.filter(p => p === b).length - prices.filter(p => p === a).length)[0]
  const p = data.product
  return {
    name: p?.name ?? '', description: p?.description ?? '', categoryId: p?.categoryId ? String(p.categoryId) : NONE,
    price: shared === undefined ? '' : String(shared),
    rows: outlets.map(o => {
      const e = o.entry
      const firstStation = o.stations.find(s => s.active)
      const kitchen = e?.skipKitchen ? READY : e?.stationId ? String(e.stationId) : firstStation ? String(firstStation.id) : READY
      return { outletId: o.id, sell: p ? !!e?.published : outlets.length === 1, special: e && e.price !== shared ? String(e.price) : '', kitchen, available: e?.available ?? true }
    }),
    choices: p?.modifiers ?? [],
  }
}

/** The one product form in a right-side Sheet: saves product, prices, stations, and modifiers in one go. */
export function ProductFormDialog({ base, productId, categories, modifiers, onClose }: {
  base: string; productId: number | null; categories: Category[]; modifiers: Modifier[]; onClose: () => void
}) {
  const url = `${base}/product-form${productId ? `?productId=${productId}` : ''}`
  const data = useQuery<ProductFormData>({ queryKey: [url], staleTime: 0 })
  return <Sheet open onOpenChange={open => { if (!open) onClose() }}>
    <SheetContent side="right" className="w-full gap-0 sm:max-w-xl">
      <SheetHeader className="border-b">
        <SheetTitle>{productId ? 'Ubah produk' : 'Tambah produk'}</SheetTitle>
        <SheetDescription>Nama, harga, tujuan dapur, dan pilihan tambahan disimpan sekaligus.</SheetDescription>
      </SheetHeader>
      {data.error && <div className="p-4"><Alert variant="destructive" role="alert"><AlertDescription>{data.error.message}</AlertDescription></Alert></div>}
      {!data.data && !data.error && <div className="p-4"><Skeleton className="h-64 w-full" /></div>}
      {data.data && <Form base={base} productId={productId} data={data.data} categories={categories} modifiers={modifiers} onClose={onClose} />}
    </SheetContent>
  </Sheet>
}

function Form({ base, productId, data, categories, modifiers, onClose }: {
  base: string; productId: number | null; data: ProductFormData; categories: Category[]; modifiers: Modifier[]; onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [d, setD] = useState(() => draftOf(data))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const single = d.rows.length === 1
  const set = (patch: Partial<Draft>) => setD(old => ({ ...old, ...patch }))
  const setRow = (outletId: number, patch: Partial<Row>) => setD(old => ({ ...old, rows: old.rows.map(r => r.outletId === outletId ? { ...r, ...patch } : r) }))
  const choice = (id: number) => d.choices.find(c => c.modifierId === id)
  const setChoice = (id: number, next: ProductModifier | null) => set({ choices: [...d.choices.filter(c => c.modifierId !== id), ...(next ? [next] : [])] })
  const outlet = (id: number) => data.outlets.find(o => o.id === id)!

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const priced = d.rows.filter(r => r.sell).find(r => !(r.special || d.price))
    if (priced) { setError(`Isi harga untuk ${outlet(priced.outletId).name}.`); return }
    setBusy(true); setError('')
    try {
      const body = {
        ...(productId ? { productId } : {}),
        name: d.name.trim(), description: d.description.trim(), categoryId: d.categoryId === NONE ? null : Number(d.categoryId),
        modifiers: d.choices,
        outlets: d.rows.map(r => r.sell
          ? { outletId: r.outletId, sell: true, price: Number(r.special || d.price), available: r.available, ...(r.kitchen === READY ? { skipKitchen: true } : { stationId: Number(r.kitchen) }) }
          : { outletId: r.outletId, sell: false }),
      }
      await request(`${base}/product-form`, 'POST', body)
      void queryClient.invalidateQueries()
      toast.success(`${body.name} disimpan.`)
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Gagal menyimpan.'); setBusy(false) }
  }

  const kitchenSelect = (r: Row, id: string) => <Select value={r.kitchen} onValueChange={kitchen => setRow(r.outletId, { kitchen })}>
    <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
    <SelectContent>
      {outlet(r.outletId).stations.filter(s => s.active || String(s.id) === r.kitchen).map(s => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
      <SelectItem value={READY}>Langsung siap (tanpa dapur)</SelectItem>
    </SelectContent>
  </Select>

  return <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
    <div className="flex-1 overflow-y-auto p-4">
      <fieldset disabled={busy} className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2 sm:col-span-2"><Label htmlFor="pf-name">Nama produk</Label><Input id="pf-name" required maxLength={100} value={d.name} onChange={e => set({ name: e.target.value })} autoComplete="off" autoFocus /></div>
          <div className="grid gap-2"><Label htmlFor="pf-price">Harga</Label><MoneyInput id="pf-price" value={d.price} onValueChange={price => set({ price })} /></div>
          <div className="grid gap-2"><Label htmlFor="pf-category">Kategori</Label>
            <Select value={d.categoryId} onValueChange={categoryId => set({ categoryId })}>
              <SelectTrigger id="pf-category" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Tanpa kategori</SelectItem>{categories.filter(c => c.active || String(c.id) === d.categoryId).map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:col-span-2"><Label htmlFor="pf-description">Deskripsi (opsional)</Label><Input id="pf-description" maxLength={300} value={d.description} onChange={e => set({ description: e.target.value })} autoComplete="off" /></div>
        </div>

        {!d.rows.length && <p className="text-sm text-muted-foreground">Belum ada outlet aktif. Produk disimpan tanpa dijual di mana pun.</p>}
        {single && (() => { const r = d.rows[0]; return <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2"><Label htmlFor="pf-kitchen">Dapur</Label>{kitchenSelect(r, 'pf-kitchen')}</div>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <span className="flex items-center gap-2"><Checkbox id="pf-sell" checked={r.sell} onCheckedChange={v => setRow(r.outletId, { sell: v === true })} /><Label htmlFor="pf-sell">Jual di {outlet(r.outletId).name}</Label></span>
            <span className="flex items-center gap-2"><Checkbox id="pf-available" checked={r.available} onCheckedChange={v => setRow(r.outletId, { available: v === true })} /><Label htmlFor="pf-available" className="text-muted-foreground">Tersedia (hapus centang saat habis)</Label></span>
          </div>
        </div> })()}
        {!single && d.rows.length > 0 && <div className="space-y-2">
          <h3 className="text-sm font-medium">Dijual di outlet</h3>
          <ul className="grid gap-3">{d.rows.map(r => { const o = outlet(r.outletId); return <li key={r.outletId} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem] sm:items-center">
            <span className="flex items-center gap-2"><Checkbox id={`pf-sell-${o.id}`} checked={r.sell} onCheckedChange={v => setRow(o.id, { sell: v === true })} /><Label htmlFor={`pf-sell-${o.id}`}>{o.code} · {o.name}</Label></span>
            {r.sell && <>
              <div><Label htmlFor={`pf-kitchen-${o.id}`} className="sr-only">Dapur di {o.name}</Label>{kitchenSelect(r, `pf-kitchen-${o.id}`)}</div>
              <div><Label htmlFor={`pf-special-${o.id}`} className="sr-only">Harga khusus di {o.name}</Label><MoneyInput id={`pf-special-${o.id}`} placeholder="Khusus" value={r.special} onValueChange={special => setRow(o.id, { special })} /></div>
              <span className="flex items-center gap-2 sm:col-span-3"><Checkbox id={`pf-available-${o.id}`} checked={r.available} onCheckedChange={v => setRow(o.id, { available: v === true })} /><Label htmlFor={`pf-available-${o.id}`} className="text-muted-foreground">Tersedia</Label></span>
            </>}
          </li> })}</ul>
          <p className="text-xs text-muted-foreground">Kosongkan harga khusus untuk memakai harga di atas. Outlet yang tidak dicentang tidak menjual produk ini.</p>
        </div>}

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Pilihan tambahan</h3>
          {!modifiers.length ? <p className="text-sm text-muted-foreground">Belum ada pilihan tambahan. Buat di tab Pilihan tambahan.</p> :
            <ul className="grid gap-2">{modifiers.filter(m => m.active || choice(m.id)).map(m => { const c = choice(m.id); return <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex min-w-36 items-center gap-2"><Checkbox id={`pf-use-${m.id}`} checked={!!c} onCheckedChange={v => setChoice(m.id, v === true ? { modifierId: m.id, required: false, isDefault: false } : null)} /><Label htmlFor={`pf-use-${m.id}`}>{m.name}</Label></span>
              {c && <>
                <span className="flex items-center gap-2"><Checkbox id={`pf-req-${m.id}`} checked={c.required} onCheckedChange={v => setChoice(m.id, { ...c, required: v === true })} /><Label htmlFor={`pf-req-${m.id}`} className="text-muted-foreground">Wajib</Label></span>
                <span className="flex items-center gap-2"><Checkbox id={`pf-def-${m.id}`} checked={c.isDefault} onCheckedChange={v => setChoice(m.id, { ...c, isDefault: v === true })} /><Label htmlFor={`pf-def-${m.id}`} className="text-muted-foreground">Terpilih otomatis</Label></span>
              </>}
            </li> })}</ul>}
        </div>

        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      </fieldset>
    </div>
    <SheetFooter className="flex-row justify-end border-t">
      <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
    </SheetFooter>
  </form>
}

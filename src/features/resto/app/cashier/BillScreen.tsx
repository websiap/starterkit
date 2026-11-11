/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Pencil, Plus, Settings2, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Separator } from '@/ui/components/separator'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { Bill, BillItem, MenuProduct, OutletModifier, Table } from '../../contract'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import AddItemDialog from './AddItemDialog'
import { BILL_STATUS_LABELS, ITEM_STATUS_LABELS, SERVICE_MODE_LABELS, SERVICE_TYPE_LABELS } from './labels'

const NONE = 'none'
type Dialog = { kind: 'add'; product: MenuProduct } | { kind: 'edit-item'; item: BillItem } | { kind: 'cancel-item'; item: BillItem } | { kind: 'bill' } | { kind: 'cancel-bill' }

function Screen({ outletId }: { outletId: number }) {
  const { billId } = useParams()
  const base = `/api/resto/outlets/${outletId}`
  const bill = useQuery<{ bill: Bill }>({ queryKey: [`${base}/bills/${billId}`] })
  const menu = useQuery<{ products: MenuProduct[] }>({ queryKey: [`${base}/menu`] })
  const mods = useQuery<{ modifiers: OutletModifier[] }>({ queryKey: [`${base}/modifiers`] })
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [`${base}/tables`] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [search, setSearch] = useState('')
  const close = () => setDialog(null)

  if (bill.isPending) return <Skeleton className="h-40 w-full" />
  if (bill.isError) return <div className="space-y-4"><Alert variant="destructive" role="alert"><AlertDescription>{bill.error.message}</AlertDescription></Alert><Button asChild variant="outline"><Link to={`/app/resto/o/${outletId}/cashier`}>Kembali ke kasir</Link></Button></div>
  const b = bill.data.bill
  const open = b.status === 'OPEN'
  const orderable = (menu.data?.products ?? []).filter((p) => p.productActive && p.entry?.published && p.entry.available && p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const itemUrl = (item: BillItem) => `${base}/bills/${b.id}/items/${item.id}`

  return <div className="space-y-6">
    <Button asChild variant="ghost" size="sm"><Link to={`/app/resto/o/${outletId}/cashier`}><ArrowLeft />Kembali ke kasir</Link></Button>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="font-mono text-2xl font-semibold tracking-tight">{b.number}</h1>
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <Badge variant={open ? 'outline' : b.status === 'CANCELED' ? 'destructive' : 'secondary'}>{BILL_STATUS_LABELS[b.status]}</Badge>
          <span>{SERVICE_TYPE_LABELS[b.serviceType]} · {SERVICE_MODE_LABELS[b.serviceMode]}</span>
          <span>· {b.tableLabel ? `Meja ${b.tableLabel}` : 'Tanpa meja'}</span>
          {b.customerName && <span>· {b.customerName}</span>}
        </p>
        {b.notes && <p className="text-sm">Catatan: {b.notes}</p>}
        {b.status === 'CANCELED' && <p className="text-sm text-muted-foreground">Dibatalkan{b.cancelReason ? `: ${b.cancelReason}` : '.'}</p>}
      </div>
      <div className="text-right"><div className="text-sm text-muted-foreground">Total</div><div className="text-2xl font-semibold" aria-live="polite">{rupiah(b.total)}</div></div>
    </div>
    {open && <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setDialog({ kind: 'bill' })}><Settings2 />Ubah meja dan catatan</Button>
      <Button variant="outline" onClick={() => setDialog({ kind: 'cancel-bill' })}><X />Batalkan bill</Button>
    </div>}

    <section className="space-y-3" aria-labelledby="bill-items">
      <h2 id="bill-items" className="text-lg font-semibold">Pesanan</h2>
      {!b.items.length && <p className="text-sm text-muted-foreground">Belum ada item.</p>}
      <ul className="divide-y rounded-lg border">
        {b.items.map((i) => {
          const dead = i.status === 'CANCELED' || i.status === 'VOID'
          return <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
            <div className={dead ? 'text-muted-foreground line-through' : ''}>
              <div className="font-medium">{i.name} <span className="text-muted-foreground">×{i.qty}</span></div>
              {i.modifiers.length > 0 && <div className="text-sm text-muted-foreground">{i.modifiers.map((m) => m.price ? `${m.name} (+${rupiah(m.price)})` : m.name).join(', ')}</div>}
              {i.note && <div className="text-sm text-muted-foreground">Catatan: {i.note}</div>}
              {i.statusReason && <div className="text-sm text-muted-foreground">Alasan: {i.statusReason}</div>}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={dead ? 'destructive' : 'secondary'}>{ITEM_STATUS_LABELS[i.status]}</Badge>
              <span className={`min-w-24 text-right font-medium ${dead ? 'text-muted-foreground line-through' : ''}`}>{rupiah(i.lineTotal)}</span>
              {open && i.status === 'ADDED' && <>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Ubah jumlah ${i.name}`} onClick={() => setDialog({ kind: 'edit-item', item: i })}><Pencil /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Batalkan ${i.name}`} onClick={() => setDialog({ kind: 'cancel-item', item: i })}><X /></Button>
              </>}
            </div>
          </li>
        })}
      </ul>
    </section>

    {open && <><Separator />
      <section className="space-y-3" aria-labelledby="bill-menu">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="bill-menu" className="text-lg font-semibold">Menu</h2>
          <div className="w-full max-w-xs"><Label htmlFor="menu-search" className="sr-only">Cari menu</Label><Input id="menu-search" type="search" placeholder="Cari menu…" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" /></div>
        </div>
        {(menu.isPending || mods.isPending) && !menu.error && <Skeleton className="h-24 w-full" />}
        {(menu.error ?? mods.error) && <Alert variant="destructive" role="alert"><AlertDescription>{(menu.error ?? mods.error)!.message}</AlertDescription></Alert>}
        {menu.data && !orderable.length && <p className="text-sm text-muted-foreground">{search ? 'Tidak ada menu yang cocok.' : 'Belum ada menu yang terbit dan tersedia di outlet ini.'}</p>}
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{orderable.map((p) => <li key={p.productId}>
          <Button variant="outline" className="h-auto w-full justify-between gap-3 py-3 text-left" disabled={!mods.data} onClick={() => setDialog({ kind: 'add', product: p })}>
            <span><span className="block font-medium">{p.name}</span>{p.categoryName && <span className="block text-xs font-normal text-muted-foreground">{p.categoryName}</span>}</span>
            <span className="flex items-center gap-1 font-medium"><Plus className="size-4" />{rupiah(p.entry!.price)}</span>
          </Button>
        </li>)}</ul>
      </section></>}

    {dialog?.kind === 'add' && mods.data && <AddItemDialog base={base} billId={b.id} product={dialog.product} modifiers={mods.data.modifiers} onClose={close} />}
    {dialog?.kind === 'edit-item' && <FormDialog title={`Ubah ${dialog.item.name}`} description="Jumlah dan catatan. Harga mengikuti harga saat item dipesan." submit="Simpan" busyLabel="Menyimpan…" onClose={close}
      onSubmit={async (data) => { await request(itemUrl(dialog.item), 'PUT', { qty: Number(data.get('qty')), note: data.get('note') }); toast.success('Item disimpan.'); close() }}>
      <div className="space-y-2"><Label htmlFor="ei-qty">Jumlah</Label><Input id="ei-qty" name="qty" type="number" inputMode="numeric" required min={1} max={1000} step={1} defaultValue={dialog.item.qty} /></div>
      <div className="space-y-2"><Label htmlFor="ei-note">Catatan</Label><Input id="ei-note" name="note" maxLength={200} defaultValue={dialog.item.note} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'cancel-item' && <FormDialog title={`Batalkan ${dialog.item.name}?`} description="Item dikeluarkan dari total. Pembatalan tercatat." submit="Batalkan item" busyLabel="Membatalkan…" destructive onClose={close}
      onSubmit={async (data) => { await request(`${itemUrl(dialog.item)}/cancel`, 'POST', { reason: data.get('reason') }); toast.success('Item dibatalkan.'); close() }}>
      <div className="space-y-2"><Label htmlFor="ci-reason">Alasan (opsional)</Label><Input id="ci-reason" name="reason" maxLength={300} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'bill' && tables.data && <FormDialog title="Ubah bill" description="Pindah meja hanya mengubah letak bill, bukan pesanan atau pembayarannya." submit="Simpan" busyLabel="Menyimpan…" onClose={close}
      onSubmit={async (data) => {
        const table = String(data.get('tableId') ?? NONE)
        await request(`${base}/bills/${b.id}`, 'PUT', { customerName: data.get('customerName'), notes: data.get('notes'), ...(b.serviceType === 'DINE_IN' ? { tableId: table === NONE ? null : Number(table) } : {}) })
        toast.success('Bill disimpan.'); close()
      }}>
      {b.serviceType === 'DINE_IN' && <div className="space-y-2"><Label htmlFor="eb-table">Meja</Label>
        <Select name="tableId" defaultValue={b.tableId ? String(b.tableId) : NONE}>
          <SelectTrigger id="eb-table" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={NONE}>Tanpa meja</SelectItem>{tables.data.tables.filter((t) => t.active || t.id === b.tableId).map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.label}{t.area ? ` · ${t.area}` : ''}{t.active ? '' : ' (diarsipkan)'}</SelectItem>)}</SelectContent>
        </Select>
      </div>}
      <div className="space-y-2"><Label htmlFor="eb-name">Nama pelanggan</Label><Input id="eb-name" name="customerName" maxLength={100} defaultValue={b.customerName} autoComplete="off" /></div>
      <div className="space-y-2"><Label htmlFor="eb-notes">Catatan bill</Label><Input id="eb-notes" name="notes" maxLength={300} defaultValue={b.notes} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'cancel-bill' && <FormDialog title={`Batalkan bill ${b.number}?`} description="Semua item yang belum diproses ikut dibatalkan. Bill tidak bisa dibuka lagi." submit="Batalkan bill" busyLabel="Membatalkan…" destructive onClose={close}
      onSubmit={async (data) => { await request(`${base}/bills/${b.id}/cancel`, 'POST', { reason: data.get('reason') }); toast.success('Bill dibatalkan.'); close() }}>
      <div className="space-y-2"><Label htmlFor="cb-reason">Alasan{b.itemCount ? '' : ' (opsional)'}</Label><Input id="cb-reason" name="reason" required={b.itemCount > 0} maxLength={300} autoComplete="off" /></div>
    </FormDialog>}
  </div>
}

/** One bill: lines, total, adding items from the outlet menu, table assignment, and cancellation. */
export default function BillScreen() {
  return <OutletGate roles={['cashier']} denied="Hanya kasir, supervisor, dan admin perusahaan yang dapat membuka bill.">
    {({ outletId }) => <Screen outletId={outletId} />}
  </OutletGate>
}

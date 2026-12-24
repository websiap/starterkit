/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, Check, DoorClosed, Percent, Send, Receipt as ReceiptIcon, Pencil, Scissors, Settings2, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { queryClient, request } from '@/ui/shared'
import type { Bill, BillItem, RestoRole, Table } from '../../contract'
import { rupiah } from '../format'
import { changeItemStatus } from '../fulfillment/status'
import { BILL_STATUS_LABELS, ITEM_STATUS_LABELS, SERVICE_MODE_LABELS, SERVICE_TYPE_LABELS } from './labels'
import { useFallbackInterval } from '../live'
import { METHOD_LABELS } from './PaymentDialog'
import { ReceiptSheet } from './ReceiptPage'
import SplitDialog from './SplitDialog'
import ChargeLines from './ChargeLines'
import RefundButton from './RefundButton'
import DiscountDialog, { useCanDiscount } from './DiscountDialog'

const NONE = 'none'
type Dialog = { kind: 'edit-item'; item: BillItem } | { kind: 'cancel-item'; item: BillItem } | { kind: 'void-item'; item: BillItem } | { kind: 'bill' } | { kind: 'cancel-bill' } | { kind: 'split' } | { kind: 'discount' }

/**
 * One order in full, in a sheet over the cashier ("Lainnya"): table and notes, split, cancel, every line with its kitchen
 * status and per-line edit, cancel, void, and delivered, then payment, receipt, and closing. Adding items, saving, and
 * paying stay on the cashier panel behind it.
 */
export default function BillSheet({ outletId, billId, role, onClose, onCanceled }: { outletId: number; billId: number; role: RestoRole; onClose: () => void; onCanceled: () => void }) {
  return <Sheet open onOpenChange={(v) => { if (!v) onClose() }}>
    <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
      <Detail outletId={outletId} billId={billId} role={role} onCanceled={onCanceled} />
    </SheetContent>
  </Sheet>
}

function Detail({ outletId, billId, role, onCanceled }: { outletId: number; billId: number; role: RestoRole; onCanceled: () => void }) {
  const base = `/api/resto/outlets/${outletId}`
  const poll = useFallbackInterval()
  const bill = useQuery<{ bill: Bill }>({ queryKey: [`${base}/bills/${billId}`], refetchInterval: poll })
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [`${base}/tables`] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const discounts = useCanDiscount(outletId, role, bill.data?.bill ?? null)
  const close = () => setDialog(null)

  if (bill.isPending) return <div className="p-4"><SheetHeader className="sr-only"><SheetTitle>Memuat pesanan</SheetTitle><SheetDescription>Memuat…</SheetDescription></SheetHeader><Skeleton className="h-40 w-full" /></div>
  if (bill.isError) return <div className="p-4"><SheetHeader className="px-0"><SheetTitle>Pesanan</SheetTitle><SheetDescription>Pesanan tidak dapat dimuat.</SheetDescription></SheetHeader><Alert variant="destructive" role="alert"><AlertDescription>{bill.error.message}</AlertDescription></Alert></div>
  const b = bill.data.bill
  const open = b.status === 'OPEN'
  const paid = b.status === 'PAID'
  const manager = role === 'supervisor' || role === 'company_admin'
  const active = b.items.filter((i) => i.status !== 'CANCELED' && i.status !== 'VOID').length
  const undelivered = b.items.filter((i) => i.status !== 'DELIVERED' && i.status !== 'CANCELED' && i.status !== 'VOID').length
  const closed = b.closedAt !== null
  const closeBill = async () => {
    try { await request(`${base}/bills/${b.id}/close`, 'POST', {}); toast.success('Pesanan ditutup.') }
    catch (error) { void queryClient.invalidateQueries(); toast.error(error instanceof Error ? error.message : 'Gagal menutup bill.') }
  }
  const deliver = async (item: BillItem) => {
    try { await changeItemStatus(outletId, item, 'DELIVERED'); toast.success(`${item.name} diantar.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah status.') }
  }
  const fresh = b.items.filter((i) => i.status === 'ADDED').length
  const send = async () => {
    try { await request(`${base}/bills/${b.id}/save`, 'POST', {}); toast.success(`${fresh} item dikirim ke dapur.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengirim pesanan.') }
  }
  const itemUrl = (item: BillItem) => `${base}/bills/${b.id}/items/${item.id}`

  return <div className="space-y-5 p-4">
    <SheetHeader className="p-0 pr-8">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <SheetTitle className="font-mono text-xl">{b.number}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-1.5">
            <Badge variant={open ? 'outline' : b.status === 'CANCELED' ? 'destructive' : 'secondary'}>{BILL_STATUS_LABELS[b.status]}</Badge>
            <span>{SERVICE_TYPE_LABELS[b.serviceType]} · {SERVICE_MODE_LABELS[b.serviceMode]}</span>
            <span>· {b.tableLabel ? `Meja ${b.tableLabel}` : 'Tanpa meja'}</span>
            {b.customerName && <span>· {b.customerName}</span>}
          </SheetDescription>
        {b.notes && <p className="text-sm">Catatan: {b.notes}</p>}
        {b.status === 'CANCELED' && <p className="text-sm text-muted-foreground">Dibatalkan{b.cancelReason ? `: ${b.cancelReason}` : '.'}</p>}
        </div>
        <div className="shrink-0 text-right"><div className="text-sm text-muted-foreground">Total</div><div className="text-xl font-semibold" aria-live="polite">{rupiah(b.total)}</div></div>
      </div>
    </SheetHeader>
    {open && <div className="flex flex-wrap items-center gap-2">
      {fresh > 0 && <Button onClick={() => void send()}><Send />Kirim ke dapur ({fresh})</Button>}
      {open && <Button variant="outline" onClick={() => setDialog({ kind: 'bill' })}><Settings2 />Ubah meja dan catatan</Button>}
      {active > 0 && discounts.can && <Button variant="outline" onClick={() => setDialog({ kind: 'discount' })}><Percent />{b.discount ? 'Ubah diskon' : 'Diskon'}</Button>}
      {active > 1 && !b.discount && <Button variant="outline" onClick={() => setDialog({ kind: 'split' })}><Scissors />Pisah pesanan</Button>}
      {open && <Button variant="outline" onClick={() => setDialog({ kind: 'cancel-bill' })}><X />Batalkan pesanan</Button>}
    </div>}
    <ChargeLines charges={b.charges} rates={open ? b.rates : undefined} />
    {open && b.discount && <p className="text-sm text-muted-foreground">Diskon: {b.discount.reason}. Hapus diskon untuk memisah pesanan.</p>}
    {paid && b.settlement && <section className="space-y-1 rounded-lg border p-3 text-sm" aria-label="Pembayaran">
      <div className="font-medium">Lunas {b.settlement.total ? rupiah(b.settlement.total) : '(total Rp 0)'}{closed ? ' · Ditutup' : ''}</div>
      {b.settlement.payments.map((p, i) => <div key={i} className="text-muted-foreground">{METHOD_LABELS[p.method]}{p.reference ? ` (${p.reference})` : ''}: {rupiah(p.amount)}</div>)}
      {b.refund && <div className="font-medium text-destructive">Direfund {rupiah(b.refund.total)} oleh {b.refund.byName}: {b.refund.reason}</div>}
      {b.settlement.cashChange !== null && <div className="text-muted-foreground">Tunai diterima {rupiah(b.settlement.cashTendered!)} · kembalian {rupiah(b.settlement.cashChange)}</div>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button variant="outline" onClick={() => setReceiptOpen(true)}><ReceiptIcon />Struk</Button>
        {manager && !b.refund && <RefundButton outletId={outletId} billId={b.id} number={b.number} total={b.settlement.total} payments={b.settlement.payments} />}
        {!closed && <Button variant="outline" disabled={undelivered > 0} onClick={() => void closeBill()}><DoorClosed />Tutup pesanan</Button>}
        {!closed && undelivered > 0 && <span className="text-muted-foreground">Masih {undelivered} item belum diantar.</span>}
      </div>
    </section>}

    <section className="space-y-3" aria-labelledby="bill-items">
      <h2 id="bill-items" className="font-semibold">Item</h2>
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
              {open && i.status === 'ADDED' && <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah jumlah ${i.name}`} onClick={() => setDialog({ kind: 'edit-item', item: i })}><Pencil /></Button>}
              {open && (i.status === 'ADDED' || i.status === 'SENT') && <Button variant="ghost" size="icon" className="size-10" aria-label={`Batalkan ${i.name}`} onClick={() => setDialog({ kind: 'cancel-item', item: i })}><X /></Button>}
              {i.status === 'READY' && <Button variant="outline" onClick={() => void deliver(i)}><Check />Sudah diantar</Button>}
              {manager && (i.status === 'IN_PREP' || i.status === 'READY' || (open && i.status === 'DELIVERED') || (paid && (i.status === 'ADDED' || i.status === 'SENT'))) && <Button variant="ghost" size="icon" className="size-10" aria-label={`Void ${i.name}`} onClick={() => setDialog({ kind: 'void-item', item: i })}><Ban /></Button>}
            </div>
          </li>
        })}
      </ul>
    </section>

    {dialog?.kind === 'edit-item' && <FormDialog title={`Ubah ${dialog.item.name}`} description="Jumlah dan catatan. Harga mengikuti harga saat item dipesan." submit="Simpan" busyLabel="Menyimpan…" onClose={close}
      onSubmit={async (data) => { await request(itemUrl(dialog.item), 'PUT', { fromQty: dialog.item.qty, qty: Number(data.get('qty')), note: data.get('note') }); toast.success('Item disimpan.'); close() }}>
      <div className="space-y-2"><Label htmlFor="ei-qty">Jumlah</Label><Input id="ei-qty" name="qty" type="number" inputMode="numeric" required min={1} max={1000} step={1} defaultValue={dialog.item.qty} /></div>
      <div className="space-y-2"><Label htmlFor="ei-note">Catatan</Label><Input id="ei-note" name="note" maxLength={200} defaultValue={dialog.item.note} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'cancel-item' && <FormDialog title={`Batalkan ${dialog.item.name}?`} description={dialog.item.status === 'SENT' ? 'Item sudah dikirim ke dapur; dapur berhenti mengerjakannya. Alasan wajib dan tercatat.' : 'Item dikeluarkan dari total. Pembatalan tercatat.'} submit="Batalkan item" busyLabel="Membatalkan…" destructive onClose={close}
      onSubmit={async (data) => { await request(`${itemUrl(dialog.item)}/cancel`, 'POST', { reason: data.get('reason') }); toast.success('Item dibatalkan.'); close() }}>
      <div className="space-y-2"><Label htmlFor="ci-reason">Alasan{dialog.item.status === 'SENT' ? '' : ' (opsional)'}</Label><Input id="ci-reason" name="reason" required={dialog.item.status === 'SENT'} maxLength={300} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'void-item' && <FormDialog title={`Void ${dialog.item.name}?`} description={paid ? 'Pesanan sudah lunas: total, pembayaran, dan struk tidak berubah. Void ini dicatat dan dilaporkan terpisah; kompensasi ke pelanggan dilakukan di luar sistem.' : 'Item dikeluarkan dari total. Void tercatat dengan alasannya.'} submit="Void item" busyLabel="Memproses…" destructive onClose={close}
      onSubmit={async (data) => { await changeItemStatus(outletId, dialog.item, 'VOID', String(data.get('reason') ?? '')); toast.success('Item di-void.'); close() }}>
      <div className="space-y-2"><Label htmlFor="vi-reason">Alasan</Label><Input id="vi-reason" name="reason" required maxLength={300} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'discount' && <DiscountDialog outletId={outletId} bill={b} limit={discounts.limit} onSaved={() => {}} onClose={close} />}
    {dialog?.kind === 'split' && <SplitDialog outletId={outletId} bill={b} onClose={close} />}
    {dialog?.kind === 'bill' && tables.data && <FormDialog title="Ubah pesanan" description="Pindah meja hanya mengubah letak pesanan, bukan pesanan atau pembayarannya." submit="Simpan" busyLabel="Menyimpan…" onClose={close}
      onSubmit={async (data) => {
        const table = String(data.get('tableId') ?? NONE)
        await request(`${base}/bills/${b.id}`, 'PUT', { customerName: data.get('customerName'), notes: data.get('notes'), ...(b.serviceType === 'DINE_IN' ? { tableId: table === NONE ? null : Number(table) } : {}) })
        toast.success('Pesanan disimpan.'); close()
      }}>
      {b.serviceType === 'DINE_IN' && <div className="space-y-2"><Label htmlFor="eb-table">Meja</Label>
        <Select name="tableId" defaultValue={b.tableId ? String(b.tableId) : NONE}>
          <SelectTrigger id="eb-table" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={NONE}>Tanpa meja</SelectItem>{tables.data.tables.filter((t) => t.active || t.id === b.tableId).map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.label}{t.area ? ` · ${t.area}` : ''}{t.active ? '' : ' (diarsipkan)'}</SelectItem>)}</SelectContent>
        </Select>
      </div>}
      <div className="space-y-2"><Label htmlFor="eb-name">Nama pelanggan</Label><Input id="eb-name" name="customerName" maxLength={100} defaultValue={b.customerName} autoComplete="off" /></div>
      <div className="space-y-2"><Label htmlFor="eb-notes">Catatan pesanan</Label><Input id="eb-notes" name="notes" maxLength={300} defaultValue={b.notes} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'cancel-bill' && <FormDialog title={`Batalkan pesanan ${b.number}?`} description="Semua item yang belum diproses ikut dibatalkan. Pesanan tidak bisa dibuka lagi." submit="Batalkan pesanan" busyLabel="Membatalkan…" destructive onClose={close}
      onSubmit={async (data) => { await request(`${base}/bills/${b.id}/cancel`, 'POST', { reason: data.get('reason') }); toast.success('Pesanan dibatalkan.'); close(); onCanceled() }}>
      <div className="space-y-2"><Label htmlFor="cb-reason">Alasan{b.itemCount ? '' : ' (opsional)'}</Label><Input id="cb-reason" name="reason" required={b.itemCount > 0} maxLength={300} autoComplete="off" /></div>
    </FormDialog>}
    <ReceiptSheet outletId={outletId} billId={receiptOpen ? b.id : null} canRefund={manager} onClose={() => setReceiptOpen(false)} />
  </div>
}

/** @jsxImportSource react */
// One product of a paid PO List order the store did not make: its refund is noted here (staff send the money), the
// order stays Terbayar, and the product is left out of shipping. Undo until the product is cancelled in its period.
import { useState } from 'react'
import { toast } from 'sonner'
import { rupiah } from '@/features/shopkit/format'
import { itemPaid, REJECT_REASON_MAX, type AdminOrder, type AdminOrderItem, type PaymentAction } from '@/features/shopkit/order'
import { refundableTotalOf, splitRefund } from '@/features/shopkit/payment'
import { Button } from '@/ui/components/button'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request, RequestError } from '@/ui/shared'
import { allowed } from '../access-client'
import { Field } from './fields'
import { NumberInput } from './NumberInput'
import { RefundPointsWarning } from './RefundPointsWarning'

export function OrderItemRefund({ order, item }: { order: AdminOrder; item: AdminOrderItem }) {
  const [open, setOpen] = useState(false)
  const paid = ['paid', 'refund_requested', 'refund_rejected'].includes(order.paymentStatus)
  const act = allowed('order.refund') && paid && item.po
  const others = order.items.some((i) => i.position !== item.position && i.po && !i.refund)
  const send = (action: PaymentAction) => request(`/api/admin/shopkit/orders/${encodeURIComponent(order.number)}/payment`, 'POST', action)
  if (item.refund) return <div className="mt-1 text-sm">
    <p className="font-medium text-destructive">Dibatalkan toko, direfund {rupiah(item.refund.amount)}{(item.refund.balance ?? 0) > 0 && <span className="font-normal text-muted-foreground"> (saldo {rupiah(item.refund.balance!)}, uang {rupiah(item.refund.money ?? 0)})</span>}</p>
    <p className="text-muted-foreground">{item.refund.note}</p>
    {act && <Button size="sm" variant="ghost" className="-ml-3 h-7" onClick={() => setOpen(true)}>Batalkan refund produk</Button>}
    <ConfirmDialog open={open} onOpenChange={setOpen} confirmLabel="Batalkan Refund" title={`Batalkan refund ${item.name}?`} description="Produk ini kembali ikut dikirim. Lakukan hanya kalau uangnya belum dikembalikan."
      onConfirm={async () => { await send({ action: 'cancel_refund_item', position: item.position }); toast.success('Refund produk dibatalkan.') }} />
  </div>
  if (!act || !others || item.shipped > 0) return null
  const paidForItem = itemPaid(order, item)
  const itemsRefunded = order.items.reduce((sum, i) => sum + (i.refund?.amount ?? 0), 0)
  const cap = refundableTotalOf(order.total, order.balanceUsed ?? 0, order.balanceState ?? 'none')
  const suggested = cap === null ? paidForItem : Math.min(paidForItem, Math.max(0, cap - itemsRefunded))
  const cappedByBalance = order.balanceState === 'returned' && suggested < paidForItem
  const prevItemBalance = order.items.reduce((sum, i) => sum + (i.refund?.balance ?? 0), 0)
  return <><Button size="sm" variant="ghost" className="-ml-3 h-7" onClick={() => setOpen(true)}>Refund produk ini</Button>
    {open && <RefundDialog order={order} prevItemBalance={prevItemBalance} suggested={suggested} cappedByBalance={cappedByBalance} item={item} onClose={() => setOpen(false)} onSave={(amount, reason) => send({ action: 'refund_item', position: item.position, amount, reason })} />}</>
}

function RefundDialog({ order, prevItemBalance, item, suggested, cappedByBalance, onClose, onSave }: { order: AdminOrder; prevItemBalance: number; item: AdminOrderItem; suggested: number; cappedByBalance: boolean; onClose: () => void; onSave: (amount: number, reason: string) => Promise<unknown> }) {
  const [amount, setAmount] = useState<number | null>(suggested)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const hasCustomer = order.customer !== null
  const split = amount !== null && amount >= 0 ? splitRefund(amount, order.balanceUsed ?? 0, order.balanceState ?? 'none', prevItemBalance, hasCustomer) : null
  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} destructive confirmLabel="Catat refund" title={`Refund ${item.name}?`}
    description="Untuk produk yang batal dibuat. Order tetap Terbayar dan produk lain tetap dikirim. Kirim uangnya ke reseller di luar aplikasi, lalu catat di sini."
    onConfirm={async () => {
      setErrors({})
      try { await onSave(amount ?? -1, reason); toast.success('Refund produk dicatat.') }
      catch (failure) {
        const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
        if (!fields) throw failure
        setErrors(fields); throw new Error('Periksa isian yang ditandai.')
      }
    }}>
    <div className="space-y-4">
      <Field id="item-refund" label="Nilai refund" error={errors.amount} hint={cappedByBalance ? `Maksimal ${rupiah(suggested)} (uang yang diterima; saldo sudah dikembalikan).` : `Yang dibayar untuk produk ini setelah diskon: ${rupiah(suggested)}. Ongkir tidak termasuk.`}><NumberInput id="item-refund" value={amount} aria-invalid={!!errors.amount} onChange={setAmount} /></Field>
      {split && (order.balanceUsed ?? 0) > 0 && (order.balanceState === 'held' && !hasCustomer
        ? <p className="text-xs text-muted-foreground">Akun pelanggan sudah dihapus. Seluruh refund ({rupiah(split.toMoney)}) harus ditransfer sendiri oleh toko.</p>
        : split.toBalance > 0
          ? <p className="text-xs text-muted-foreground">Kembali ke saldo: <strong>{rupiah(split.toBalance)}</strong>. Harus ditransfer sendiri oleh toko: <strong>{rupiah(split.toMoney)}</strong>.</p>
          : <p className="text-xs text-muted-foreground">Seluruh refund ({rupiah(split.toMoney)}) harus ditransfer sendiri oleh toko.</p>)}
      <Field id="item-reason" label="Alasan" error={errors.reason}><Textarea id="item-reason" className="field-sizing-fixed" rows={2} maxLength={REJECT_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <RefundPointsWarning orderNumber={order.number} input={amount !== null && amount >= 0 ? { position: item.position, amount } : null} />
    </div>
  </ConfirmDialog>
}

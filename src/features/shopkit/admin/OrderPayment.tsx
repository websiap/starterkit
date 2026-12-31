/** @jsxImportSource react */
// Payment actions on an order (Berdu's): Tandai Terbayar, Konfirmasi Pembayaran / Belum Dibayar for a buyer's report,
// Tolak Order, Tandai Expired, Ubah Metode, Ubah Total, and the rate of a Menunggu Ongkir order. The server decides
// what each state allows; `paymentChoices` only hides what it would refuse.
import { DISPLAY_PAYMENT_METHOD_LABELS, dueOf, PAYMENT_METHOD_LABELS, PAYMENT_METHODS, refundableTotalOf, splitRefund, type PaymentMethod } from '../payment'
import { paymentPermission } from '../permissions'
import { allowed } from '../access-client'
import { useState } from 'react'
import { toast } from 'sonner'
import { rupiah } from '@/features/shopkit/format'
import { REFUND_MODE_LABELS, REJECT_REASON_MAX, type AdminOrder, type OrderSummary, type PaymentAction, type RefundMode } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { NumberInput } from './NumberInput'
import { SendEmailTick } from './fields'
import { RefundPointsWarning } from './RefundPointsWarning'

export type PaymentDialog = 'paid' | 'reject_report' | 'reject' | 'expire' | 'method' | 'total' | 'shipping_cost' | 'refund' | 'reject_refund' | 'cancel_refund'
type Facts = Pick<OrderSummary, 'payment_status' | 'shipping_status' | 'payment_method' | 'total' | 'balance_used' | 'balance_state'> & {
  shipping_cost?: number | null; shipping_paid?: number | null; item_refund_balance?: number; has_customer?: boolean
}

const NOT_SENT = ['unshipped', 'packed']
const WAITING = ['unpaid', 'confirmable', 'awaiting_shipping_cost']

/** The actions an order's state and the staff account's access allow, in the order they are offered. */
export const paymentChoices = (o: Facts) => stateChoices(o).filter((choice) => allowed(paymentPermission(choice)))

function stateChoices(o: Facts): PaymentDialog[] {
  const s = o.payment_status
  const choices: PaymentDialog[] = []
  if (s === 'awaiting_shipping_cost' || (s === 'cod' && o.shipping_cost === null)) choices.push('shipping_cost')
  if (s === 'confirmable') choices.push('paid', 'reject_report')
  else if (['unpaid', 'cod', 'expired'].includes(s) && o.total !== null) choices.push('paid')
  if (['unpaid', 'confirmable', 'cod'].includes(s) && o.total !== null) choices.push('total')
  if (['unpaid', 'cod'].includes(s) && NOT_SENT.includes(o.shipping_status) && o.total !== null && o.shipping_cost !== null) choices.push('method')
  if (WAITING.includes(s)) choices.push('expire')
  if ((WAITING.includes(s) || s === 'cod') && NOT_SENT.includes(o.shipping_status)) choices.push('reject')
  if (['paid', 'refund_requested', 'refund_rejected'].includes(s) && o.total !== null) choices.push('refund')
  if (s === 'refund_requested') choices.push('reject_refund')
  if (s === 'refunded') choices.push('cancel_refund')
  return choices
}

export const PAYMENT_ACTION_LABELS: Record<PaymentDialog, string> = {
  paid: 'Tandai Terbayar', reject_report: 'Belum Dibayar', reject: 'Tolak Order', expire: 'Tandai Expired', method: 'Ubah Metode', total: 'Ubah Total', shipping_cost: 'Isi Ongkir',
  refund: 'Refund Order', reject_refund: 'Tolak Refund', cancel_refund: 'Batalkan Refund',
}

const send = (number: string, action: PaymentAction, sendEmail?: boolean) => request(`/api/admin/shopkit/orders/${encodeURIComponent(number)}/payment`, 'POST', { ...action, sendEmail })

/** One dialog for whichever action was chosen. `order` is the list row or the detail. */
export function PaymentActionDialog({ number, facts, dialog, report, onClose }: {
  number: string; facts: Facts; dialog: PaymentDialog | null; report?: AdminOrder['payments'][number]; onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [email, setEmail] = useState(true)
  const [mode, setMode] = useState<RefundMode>('total')
  const [method, setMethod] = useState<PaymentMethod | null>(null)
  const open = dialog !== null
  const close = (next: boolean) => { if (!next) { onClose(); setReason(''); setAmount(null); setEmail(true); setMode('total'); setMethod(null) } }
  const done = (message: string) => toast.success(message)
  const confirmable = facts.payment_status === 'confirmable'
  const total = facts.total
  const due = dueOf(total, facts.balance_used ?? 0)

  switch (dialog) {
    case 'paid': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel={confirmable ? 'Konfirmasi Pembayaran' : 'Ya, Terbayar'}
      title={confirmable ? 'Konfirmasi pembayaran ini?' : 'Tandai order ini terbayar?'}
      description={confirmable && report
        ? `Pembeli melaporkan transfer ${rupiah(report.amount)} dari ${report.fromBank} a.n. ${report.fromName} ke ${report.toBank} ${report.toNumber} (${report.transferDate}). Pastikan dana sudah masuk ke rekening.`
        : (facts.balance_used ?? 0) > 0
          ? `Sisa bayar ${due === null ? '' : rupiah(due)} (total ${total === null ? '' : rupiah(total)}, saldo ${rupiah(facts.balance_used ?? 0)}). Pastikan pembayaran sudah diterima.`
          : `Total ${total === null ? '' : rupiah(total)}. Pastikan pembayaran sudah diterima.`}
      onConfirm={async () => { await send(number, { action: 'paid' }, email); done('Order terbayar.') }}>
      {confirmable && report && due !== null && report.amount !== due && <p className="text-sm font-medium text-destructive">Jumlah yang dilaporkan berbeda dari {(facts.balance_used ?? 0) > 0 ? 'sisa bayar' : 'total order'} ({rupiah(due)}).</p>}
      <SendEmailTick checked={email} onChange={setEmail} />
    </ConfirmDialog>
    case 'reject_report': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Belum Dibayar" destructive
      title="Tolak konfirmasi pembayaran ini?" description="Status kembali ke Belum Dibayar, dan pembeli bisa mengirim konfirmasi lagi."
      onConfirm={async () => { await send(number, { action: 'reject_report' }); done('Konfirmasi pembayaran ditolak.') }} />
    case 'expire': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Tandai Expired" destructive
      title="Tandai order ini expired?" description="Stok yang sudah dikurangi dikembalikan. Order bisa tetap ditandai terbayar nanti."
      onConfirm={async () => { await send(number, { action: 'expire' }); done('Order ditandai expired.') }} />
    case 'reject': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Tolak Order" destructive
      title="Tolak order ini?" description="Stok yang sudah dikurangi dikembalikan. Alasan dicatat di Riwayat."
      onConfirm={async () => {
        if (reason.trim().length < 3) throw new Error('Tulis alasan penolakan.')
        await send(number, { action: 'reject', reason }, email); done('Order ditolak.')
      }}>
      <div className="space-y-1.5"><Label htmlFor="reject-reason">Alasan</Label>
        <Textarea id="reject-reason" className="field-sizing-fixed" rows={3} maxLength={REJECT_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <SendEmailTick checked={email} onChange={setEmail} />
    </ConfirmDialog>
    case 'method': {
      const others = PAYMENT_METHODS.filter((m) => m !== facts.payment_method)
      const next = method && others.includes(method) ? method : others[0]!
      return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Ubah Metode"
        title="Ubah metode pembayaran" description={`Sekarang ${DISPLAY_PAYMENT_METHOD_LABELS[facts.payment_method]}.`}
        onConfirm={async () => { await send(number, { action: 'method', method: next }); done('Metode pembayaran diubah.') }}>
        <div className="space-y-1.5"><Label htmlFor="new-method">Metode baru</Label>
          <select id="new-method" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={next} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {others.map((value) => <option key={value} value={value}>{PAYMENT_METHOD_LABELS[value]}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">{next === 'transfer' ? 'Order mendapat kode unik baru (kalau toko memakainya) dan batas waktu bayar dihitung ulang.'
            : next === 'online' ? 'Kode unik dilepas dan batas waktu bayar dihitung ulang. Pembeli membayar lewat halaman invoice.' : 'Kode unik dilepas dan order tidak expired.'}</p></div>
      </ConfirmDialog>
    }
    case 'total': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Simpan Total"
      title="Ubah total order" description={`Total sekarang ${total === null ? '-' : rupiah(total)}. Total baru tampil di invoice pembeli.`}
      onConfirm={async () => {
        if (amount === null) throw new Error('Isi total baru.')
        await send(number, { action: 'total', total: amount }); done('Total diubah.')
      }}>
      <div className="space-y-1.5"><Label htmlFor="new-total">Total baru</Label><NumberInput id="new-total" value={amount} onChange={setAmount} /></div>
    </ConfirmDialog>
    case 'shipping_cost': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Simpan Ongkir"
      title="Isi ongkos kirim" description="Pembeli memilih kurir yang tarifnya dihitung staf. Setelah diisi, total dihitung dan pembeli bisa membayar."
      onConfirm={async () => {
        if (amount === null) throw new Error('Isi ongkos kirim.')
        await send(number, { action: 'shipping_cost', cost: amount }); done('Ongkos kirim disimpan.')
      }}>
      <div className="space-y-1.5"><Label htmlFor="shipping-cost">Ongkos kirim</Label><NumberInput id="shipping-cost" value={amount} onChange={setAmount} /></div>
    </ConfirmDialog>
    case 'refund': {
      const shippingPaid = facts.shipping_paid ?? facts.shipping_cost ?? 0
      const maxRefund = refundableTotalOf(total, facts.balance_used ?? 0, facts.balance_state ?? 'none')
      const value = maxRefund === null ? null : mode === 'total' ? maxRefund : mode === 'minus_shipping' ? Math.max(0, maxRefund - shippingPaid) : amount
      return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Refund Order" destructive
        title="Refund order ini?" description="Status menjadi Telah direfund. Stok tidak dikembalikan; pakai Retur Barang bila barangnya kembali."
        onConfirm={async () => {
          if (mode === 'custom' && amount === null) throw new Error('Isi nilai refund.')
          if (reason.trim().length < 3) throw new Error('Tulis alasan refund.')
          await send(number, { action: 'refund', mode, amount: mode === 'custom' ? amount : null, reason }, email); done('Order direfund.')
        }}>
        <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Nilai</legend>
          {(Object.keys(REFUND_MODE_LABELS) as RefundMode[]).map((m) => <label key={m} className="flex items-center gap-2 text-sm">
            <input type="radio" name="refund-mode" className="accent-primary" checked={mode === m} onChange={() => setMode(m)} />{REFUND_MODE_LABELS[m]}
            {m !== 'custom' && maxRefund !== null && <span className="text-muted-foreground">({rupiah(m === 'total' ? maxRefund : Math.max(0, maxRefund - shippingPaid))})</span>}
          </label>)}
        </fieldset>
        {mode === 'custom' && <div className="space-y-1.5"><Label htmlFor="refund-amount">Nilai refund</Label><NumberInput id="refund-amount" value={amount} onChange={setAmount} />
          {maxRefund !== null && facts.balance_state === 'returned' && (facts.balance_used ?? 0) > 0 && <p className="text-xs text-muted-foreground">Maksimal {rupiah(maxRefund)} (uang yang diterima; saldo sudah dikembalikan).</p>}</div>}
        <div className="space-y-1.5"><Label htmlFor="refund-reason">Alasan</Label>
          <Textarea id="refund-reason" className="field-sizing-fixed" rows={2} maxLength={REJECT_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        {value !== null && (() => {
          const split = splitRefund(value, facts.balance_used ?? 0, facts.balance_state ?? 'none', facts.item_refund_balance ?? 0, facts.has_customer !== false)
          const deletedHeld = (facts.balance_used ?? 0) > 0 && facts.balance_state === 'held' && facts.has_customer === false
          return <div className="space-y-1 text-sm">
            <p>Direfund: <span className="font-medium tabular-nums">{rupiah(value)}</span></p>
            {(facts.balance_used ?? 0) > 0 && (deletedHeld
              ? <p className="text-xs text-muted-foreground">Akun pelanggan sudah dihapus. Seluruh refund ({rupiah(split.toMoney)}) harus ditransfer sendiri oleh toko.</p>
              : split.toBalance > 0
                ? <p className="text-xs text-muted-foreground">Kembali ke saldo: <strong>{rupiah(split.toBalance)}</strong>. Harus ditransfer sendiri oleh toko: <strong>{rupiah(split.toMoney)}</strong>.</p>
                : <p className="text-xs text-muted-foreground">Seluruh refund ({rupiah(split.toMoney)}) harus ditransfer sendiri oleh toko.</p>)}
          </div>
        })()}
        <RefundPointsWarning orderNumber={number} input={mode === 'custom' ? (amount !== null ? { mode, amount } : null) : { mode }} />
        <SendEmailTick checked={email} onChange={setEmail} />
      </ConfirmDialog>
    }
    case 'reject_refund': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Tolak Refund" destructive
      title="Tolak permintaan refund?" description="Status menjadi Refund Ditolak. Order tetap bisa direfund nanti."
      onConfirm={async () => {
        if (reason.trim().length < 3) throw new Error('Tulis alasan penolakan.')
        await send(number, { action: 'reject_refund', reason }, email); done('Permintaan refund ditolak.')
      }}>
      <div className="space-y-1.5"><Label htmlFor="reject-refund-reason">Alasan</Label>
        <Textarea id="reject-refund-reason" className="field-sizing-fixed" rows={3} maxLength={REJECT_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <SendEmailTick checked={email} onChange={setEmail} />
    </ConfirmDialog>
    case 'cancel_refund': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Batalkan Refund"
      title="Batalkan refund ini?" description="Status kembali ke Terbayar dan nilai refund dihapus."
      onConfirm={async () => { await send(number, { action: 'cancel_refund' }); done('Refund dibatalkan.') }} />
    default: return null
  }
}

/** The detail page's payment buttons. */
export function OrderPaymentActions({ order }: { order: AdminOrder }) {
  const [dialog, setDialog] = useState<PaymentDialog | null>(null)
  const shippingOff = order.discounts.filter((d) => d.shipping).reduce((sum, d) => sum + d.amount, 0)
  const facts: Facts = { payment_status: order.paymentStatus, shipping_status: order.shippingStatus, payment_method: order.paymentMethod,
    balance_used: order.balanceUsed ?? 0, balance_state: order.balanceState ?? 'none',
    item_refund_balance: order.items.reduce((sum, i) => sum + (i.refund?.balance ?? 0), 0),
    has_customer: order.customer !== null,
    total: order.total === null ? null : order.total - order.items.reduce((sum, i) => sum + (i.refund?.amount ?? 0), 0),
    shipping_cost: order.shipping.cost, shipping_paid: order.shipping.cost === null ? null : Math.max(0, order.shipping.cost - shippingOff) }
  const choices = paymentChoices(facts)
  if (!choices.length) return null
  const confirmable = order.paymentStatus === 'confirmable'
  const primary: PaymentDialog[] = ['shipping_cost', 'paid']
  return <div className="flex flex-wrap gap-2">
    {choices.map((choice) => <Button key={choice} size="sm"
      variant={primary.includes(choice) ? 'default' : choice === 'reject' || choice === 'expire' || choice === 'reject_report' ? 'ghost' : 'outline'}
      className={choice === 'reject' ? 'text-destructive hover:text-destructive' : undefined}
      onClick={() => setDialog(choice)}>{choice === 'paid' && confirmable ? 'Konfirmasi Pembayaran' : PAYMENT_ACTION_LABELS[choice]}</Button>)}
    <PaymentActionDialog number={order.number} facts={facts} dialog={dialog} report={order.payments.find((p) => p.status === 'pending')} onClose={() => setDialog(null)} />
  </div>
}

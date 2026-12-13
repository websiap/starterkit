/** @jsxImportSource react */
// Payment actions on an order (Berdu's): Tandai Terbayar, Konfirmasi Pembayaran / Belum Dibayar for a buyer's report,
// Tolak Order, Tandai Expired, Ubah Metode, Ubah Total, and the rate of a Menunggu Ongkir order. The server decides
// what each state allows; `paymentChoices` only hides what it would refuse.
import { useState } from 'react'
import { toast } from 'sonner'
import { rupiah } from '@/features/shopkit/format'
import { REJECT_REASON_MAX, type AdminOrder, type OrderSummary, type PaymentAction } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { NumberInput } from './NumberInput'
import { SendEmailTick } from './fields'

export type PaymentDialog = 'paid' | 'reject_report' | 'reject' | 'expire' | 'method' | 'total' | 'shipping_cost'
type Facts = Pick<OrderSummary, 'payment_status' | 'shipping_status' | 'payment_method' | 'total'> & { shipping_cost?: number | null }

const NOT_SENT = ['unshipped', 'packed']
const WAITING = ['unpaid', 'confirmable', 'awaiting_shipping_cost']

/** The actions an order's state allows, in the order they are offered. */
export function paymentChoices(o: Facts): PaymentDialog[] {
  const s = o.payment_status
  const choices: PaymentDialog[] = []
  if (s === 'awaiting_shipping_cost' || (s === 'cod' && o.shipping_cost === null)) choices.push('shipping_cost')
  if (s === 'confirmable') choices.push('paid', 'reject_report')
  else if (['unpaid', 'cod', 'expired'].includes(s) && o.total !== null) choices.push('paid')
  if (['unpaid', 'confirmable', 'cod'].includes(s) && o.total !== null) choices.push('total')
  if (['unpaid', 'cod'].includes(s) && NOT_SENT.includes(o.shipping_status) && o.total !== null && o.shipping_cost !== null) choices.push('method')
  if (WAITING.includes(s)) choices.push('expire')
  if ((WAITING.includes(s) || s === 'cod') && NOT_SENT.includes(o.shipping_status)) choices.push('reject')
  return choices
}

export const PAYMENT_ACTION_LABELS: Record<PaymentDialog, string> = {
  paid: 'Tandai Terbayar', reject_report: 'Belum Dibayar', reject: 'Tolak Order', expire: 'Tandai Expired', method: 'Ubah Metode', total: 'Ubah Total', shipping_cost: 'Isi Ongkir',
}

const send = (number: string, action: PaymentAction, sendEmail?: boolean) => request(`/api/admin/shopkit/orders/${encodeURIComponent(number)}/payment`, 'POST', { ...action, sendEmail })

/** One dialog for whichever action was chosen. `order` is the list row or the detail. */
export function PaymentActionDialog({ number, facts, dialog, report, onClose }: {
  number: string; facts: Facts; dialog: PaymentDialog | null; report?: AdminOrder['payments'][number]; onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [email, setEmail] = useState(true)
  const open = dialog !== null
  const close = (next: boolean) => { if (!next) { onClose(); setReason(''); setAmount(null); setEmail(true) } }
  const done = (message: string) => toast.success(message)
  const confirmable = facts.payment_status === 'confirmable'
  const total = facts.total

  switch (dialog) {
    case 'paid': return <ConfirmDialog open={open} onOpenChange={close} confirmLabel={confirmable ? 'Konfirmasi Pembayaran' : 'Ya, Terbayar'}
      title={confirmable ? 'Konfirmasi pembayaran ini?' : 'Tandai order ini terbayar?'}
      description={confirmable && report
        ? `Pembeli melaporkan transfer ${rupiah(report.amount)} dari ${report.fromBank} a.n. ${report.fromName} ke ${report.toBank} ${report.toNumber} (${report.transferDate}). Pastikan dana sudah masuk ke rekening.`
        : `Total ${total === null ? '' : rupiah(total)}. Pastikan pembayaran sudah diterima.`}
      onConfirm={async () => { await send(number, { action: 'paid' }, email); done('Order terbayar.') }}>
      {confirmable && report && total !== null && report.amount !== total && <p className="text-sm font-medium text-destructive">Jumlah yang dilaporkan berbeda dari total order ({rupiah(total)}).</p>}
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
        <Textarea id="reject-reason" rows={3} maxLength={REJECT_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <SendEmailTick checked={email} onChange={setEmail} />
    </ConfirmDialog>
    case 'method': {
      const next = facts.payment_method === 'cod' ? 'transfer' : 'cod'
      return <ConfirmDialog open={open} onOpenChange={close} confirmLabel="Ubah Metode"
        title={`Ubah ke ${next === 'cod' ? 'Bayar di Tempat' : 'Transfer Bank'}?`}
        description={next === 'cod' ? 'Kode unik dilepas dan total menjadi tanpa kode unik.' : 'Order mendapat kode unik baru (kalau toko memakainya) dan batas waktu bayar dihitung ulang.'}
        onConfirm={async () => { await send(number, { action: 'method', method: next }); done('Metode pembayaran diubah.') }} />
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
    default: return null
  }
}

/** The detail page's payment buttons. */
export function OrderPaymentActions({ order }: { order: AdminOrder }) {
  const [dialog, setDialog] = useState<PaymentDialog | null>(null)
  const facts: Facts = { payment_status: order.paymentStatus, shipping_status: order.shippingStatus, payment_method: order.paymentMethod, total: order.total, shipping_cost: order.shipping.cost }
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

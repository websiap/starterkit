/** @jsxImportSource react */
// What staff do to a whole PO List period from its recap: open payment or move its deadline, cancel one product or the
// period, and finish it. A refusal names the orders in the way, with links.
import { useState, type ReactNode } from 'react'
import { AdminLink } from './RequireAccess'
import { formatNumber } from '@/features/shopkit/format'
import { PO_LIMITS, type PoPeriod, type PoRecap } from '@/features/shopkit/po'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request, RequestError } from '@/ui/shared'
import { Field, SendEmailTick } from './fields'

export type PoDialog = { kind: 'pay' } | { kind: 'cancel' } | { kind: 'finish' } | { kind: 'cancel_item'; code: string; name: string }
type Failure = { errors?: Record<string, string>; orders?: string[] } | null
export const failureOf = (error: unknown): Failure => error instanceof RequestError ? error.data as Failure : null

/** Runs `save`, showing field errors under their fields and blocking orders as links; the dialog stays open on either. */
export function useFailures() {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [orders, setOrders] = useState<string[]>([])
  const run = async (save: () => Promise<unknown>) => {
    setErrors({}); setOrders([])
    try { await save() } catch (error) {
      const failure = failureOf(error)
      if (failure?.orders) setOrders(failure.orders)
      if (!failure?.errors) throw error
      setErrors(failure.errors); throw new Error('Periksa isian yang ditandai.')
    }
  }
  return { errors, orders, run }
}

const Blockers = ({ orders }: { orders: string[] }) => orders.length > 0 && <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm" role="alert">
  <p className="font-medium">Selesaikan {formatNumber(orders.length)} order ini dulu:</p>
  <ul className="mt-1 flex max-h-32 flex-wrap gap-x-3 gap-y-1 overflow-y-auto">{orders.map((n) => <li key={n}><AdminLink className="text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(n)}`} target="_blank">#{n}</AdminLink></li>)}</ul>
</div>

export function PoActionDialog({ dialog, recap, onClose, onDone }: { dialog: PoDialog; recap: PoRecap; onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const { period, partners } = recap
  const paying = period.status === 'payment'
  const [day, setDay] = useState(period.payUntil ?? '')
  const [reason, setReason] = useState('')
  const [email, setEmail] = useState(true)
  const { errors, orders, run } = useFailures()
  const act = (body: object, message: string) => run(async () => {
    await request<PoPeriod>(`/api/admin/shopkit/po/${period.code}/action`, 'POST', { ...body, sendEmail: email })
    await onDone(message)
  })
  const props = { open: true, onOpenChange: (open: boolean) => { if (!open) onClose() } }
  const why = (hint: string): ReactNode => <Field id="po-reason" label="Alasan" error={errors.reason} hint={hint}><Textarea id="po-reason" className="field-sizing-fixed" rows={2} maxLength={PO_LIMITS.reason} value={reason} aria-invalid={!!errors.reason} onChange={(e) => setReason(e.target.value)} /></Field>
  const tick = <SendEmailTick checked={email} onChange={setEmail} label="Kirim email ke reseller" />
  switch (dialog.kind) {
    case 'pay': return <ConfirmDialog {...props} title={paying ? 'Ubah batas bayar' : 'Buka pembayaran'} confirmLabel={paying ? 'Simpan' : 'Buka pembayaran'}
      description={paying ? 'Berlaku untuk semua reseller. Untuk satu reseller saja, pakai Perpanjang di barisnya.' : 'Reseller bisa langsung checkout dari List Komitmennya. Setelah dibuka, pembayaran tidak bisa ditutup lagi selain lewat batas bayarnya.'}
      onConfirm={() => act({ action: 'pay', payUntil: day }, paying ? 'Batas bayar diubah.' : 'Pembayaran dibuka.')}>
      <Field id="pay-until" label="Batas bayar" error={errors.payUntil} hint="Berlaku sampai akhir hari itu."><Input id="pay-until" type="date" value={day} aria-invalid={!!errors.payUntil} onChange={(e) => setDay(e.target.value)} /></Field>
      {!paying && tick}
    </ConfirmDialog>
    case 'cancel_item': return <ConfirmDialog {...props} destructive title={`Batalkan ${dialog.name}?`} confirmLabel="Batalkan produk" cancelLabel="Kembali"
      description={`Untuk produk yang tidak jadi dibuat.${paying ? ' Order yang belum dibayar dengan produk ini ditolak, dan sisa isinya kembali ke List Komitmen. Order yang sudah dibayar harus direfund dulu.' : ''} Tidak bisa diurungkan.`}
      onConfirm={() => act({ action: 'cancel_item', code: dialog.code, reason }, 'Produk dibatalkan.')}>
      <div className="space-y-4">{why('Terlihat oleh reseller.')}{tick}<Blockers orders={orders} /></div>
    </ConfirmDialog>
    case 'cancel': return <ConfirmDialog {...props} destructive title="Batalkan periode ini?" confirmLabel="Batalkan periode" cancelLabel="Kembali"
      description={`Semua komitmen di periode ini gugur.${paying ? ' Order yang belum dibayar ditolak. Order yang sudah dibayar harus direfund dulu.' : ''} Tidak bisa diurungkan.`}
      onConfirm={() => act({ action: 'cancel', reason }, 'Periode dibatalkan.')}>
      <div className="space-y-4">{why('Terlihat oleh reseller.')}{tick}<Blockers orders={orders} /></div>
    </ConfirmDialog>
    case 'finish': {
      const owing = partners.filter((p) => p.status !== null && p.status !== 'paid')
      const extended = owing.filter((p) => p.extended !== null).length
      return <ConfirmDialog {...props} title="Selesaikan periode ini?" confirmLabel="Selesaikan"
        description="Checkout ditutup dan hasilnya disimpan untuk laporan. Tidak bisa dibuka lagi."
        onConfirm={() => act({ action: 'finish' }, 'Periode selesai.')}>
        {(owing.length > 0 || orders.length > 0) && <div className="space-y-3">
          {owing.length > 0 && <p className="text-sm">{formatNumber(owing.length)} reseller belum lunas dan tidak bisa membayar lagi dari periode ini{extended > 0 && `, termasuk ${formatNumber(extended)} yang batas bayarnya diperpanjang`}.</p>}
          <Blockers orders={orders} /></div>}
      </ConfirmDialog>
    }
  }
}

/** @jsxImportSource react */
// The detail page's Pengiriman box: shipments with their resi, and Berdu's shipping actions. Kirim Barang has its own
// page (OrderFulfill), at Berdu's address /admin/order/fullfill/:number.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { SHIPMENT_LIMITS, type AdminOrder, type ShipmentView, type ShippingAction } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { ShippingBadge } from './OrderStatus'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
export const sendShipping = (number: string, action: ShippingAction, sendEmail?: boolean) => request(`/api/admin/shopkit/orders/${encodeURIComponent(number)}/shipping`, 'POST', { ...action, sendEmail })

/** Whether Kirim Barang is open for an order in this state. */
export const canShip = (payment: string, shipping: string) => (payment === 'paid' || payment === 'cod') && ['unshipped', 'packed', 'partial'].includes(shipping)

export function OrderShippingBox({ order }: { order: AdminOrder }) {
  const [dialog, setDialog] = useState<'pack' | 'cancel_shipment' | 'delivered' | null>(null)
  const [editing, setEditing] = useState<ShipmentView | null>(null)
  const payable = order.paymentStatus === 'paid' || order.paymentStatus === 'cod'
  const s = order.shippingStatus
  const names = new Map(order.items.map((i) => [i.position, `${i.name}${i.variant ? ` (${i.variant})` : ''}`]))
  const run = async (action: ShippingAction, message: string) => { await sendShipping(order.number, action); toast.success(message) }
  const hint = !payable && s === 'unshipped' ? 'Barang dikirim setelah order terbayar (atau Bayar di Tempat).'
    : order.shipping.pickup && canShip(order.paymentStatus, s) ? 'Pembeli mengambil sendiri di toko. Pakai Kirim Barang saat barang diserahkan.' : null

  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-medium">Pengiriman</h2><ShippingBadge status={s} />
      <span className="text-sm text-muted-foreground">{order.shipping.pickup ? 'Ambil di Toko' : order.shipping.name}</span></div>
    {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    {order.shipments.length > 0 && <ul className="divide-y rounded-lg border text-sm">
      {order.shipments.map((shipment) => <li key={shipment.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <p className="font-medium">{shipment.courier}{shipment.resi ? <span className="font-mono"> · {shipment.resi}</span> : <span className="font-normal text-muted-foreground"> · tanpa resi</span>}</p>
          <p className="text-muted-foreground">{shipment.items.map((i) => `${i.qty} × ${names.get(i.position)}`).join(', ')}</p>
          <p className="text-xs text-muted-foreground">{time.format(new Date(shipment.at))}{shipment.actor && ` · ${shipment.actor}`}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setEditing(shipment)}>Ubah Nomor Resi</Button>
      </li>)}
    </ul>}
    <div className="flex flex-wrap gap-2">
      {canShip(order.paymentStatus, s) && <Button size="sm" asChild><Link to={`/admin/order/fullfill/${encodeURIComponent(order.number)}`}>Kirim Barang</Link></Button>}
      {payable && s === 'unshipped' && <Button size="sm" variant="outline" onClick={() => setDialog('pack')}>Telah Dipacking</Button>}
      {s === 'shipped' && <Button size="sm" variant="outline" onClick={() => setDialog('delivered')}>Tandai Sampai</Button>}
      {(s === 'partial' || s === 'shipped') && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDialog('cancel_shipment')}>Batalkan Pengiriman</Button>}
    </div>
    <ConfirmDialog open={dialog === 'pack'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel="Telah Dipacking"
      title="Tandai sudah dipacking?" description="Order pindah ke tab Sudah Dipacking." onConfirm={() => run({ action: 'pack' }, 'Ditandai sudah dipacking.')} />
    <ConfirmDialog open={dialog === 'delivered'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel="Tandai Sampai"
      title="Tandai semua barang sudah sampai?" description="Order menjadi Semua Sampai dan pindah ke tab Selesai." onConfirm={() => run({ action: 'delivered' }, 'Ditandai sampai.')} />
    <ConfirmDialog open={dialog === 'cancel_shipment'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel="Batalkan Pengiriman" destructive
      title="Batalkan pengiriman?" description="Semua catatan pengiriman dan resinya dihapus, dan status kembali ke Belum Dikirim. Stok tidak berubah."
      onConfirm={() => run({ action: 'cancel_shipment' }, 'Pengiriman dibatalkan.')} />
    {editing && <ResiDialog number={order.number} shipment={editing} onClose={() => setEditing(null)} />}
  </section>
}

function ResiDialog({ number, shipment, onClose }: { number: string; shipment: ShipmentView; onClose: () => void }) {
  const [courier, setCourier] = useState(shipment.courier)
  const [resi, setResi] = useState(shipment.resi)
  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} confirmLabel="Simpan" title="Ubah Nomor Resi"
    onConfirm={async () => {
      if (!courier.trim()) throw new Error('Isi nama kurir.')
      await sendShipping(number, { action: 'resi', shipmentId: shipment.id, courier, resi }); toast.success('Nomor resi disimpan.')
    }}>
    <div className="space-y-3">
      <div className="space-y-1.5"><Label htmlFor="edit-courier">Kurir</Label><Input id="edit-courier" maxLength={SHIPMENT_LIMITS.courier} value={courier} onChange={(e) => setCourier(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor="edit-resi">Nomor Resi</Label><Input id="edit-resi" maxLength={SHIPMENT_LIMITS.resi} value={resi} onChange={(e) => setResi(e.target.value)} /></div>
    </div>
  </ConfirmDialog>
}

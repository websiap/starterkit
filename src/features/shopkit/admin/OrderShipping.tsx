/** @jsxImportSource react */
// The detail page's Pengiriman box: shipments with their resi, and Berdu's shipping actions. Kirim Barang has its own
// page (OrderFulfill), at Berdu's address /admin/order/fullfill/:number.
import { allowed } from '../access-client'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { SHIPMENT_LIMITS, type AdminOrder, type ShipmentView, type ShippingAction } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { ShippingBadge } from './OrderStatus'
import type { TrackingLink } from '@/features/shopkit/tracking-link'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
export const sendShipping = (number: string, action: ShippingAction, sendEmail?: boolean) => request(`/api/admin/shopkit/orders/${encodeURIComponent(number)}/shipping`, 'POST', { ...action, sendEmail })

/** Whether Kirim Barang is open for an order in this state. */
export const canShip = (payment: string, shipping: string) => (payment === 'paid' || payment === 'cod') && ['unshipped', 'packed', 'partial'].includes(shipping)
/** Whether Retur Barang is open: something was sent, and the order has no return yet. */
export const canReturn = (shipping: string) => ['partial', 'shipped', 'delivered'].includes(shipping)

/** Lacak: the courier's page for a resi. When that page takes no number from the address, the number is copied. */
function TrackLink({ resi, track }: { resi: string; track: TrackingLink | null }) {
  if (!track) return null
  return <a href={track.url} target="_blank" rel="noopener noreferrer" aria-label={`Lacak resi ${resi}`} className="ml-2 inline-flex items-center gap-0.5 font-sans text-sm font-normal text-primary underline-offset-4 hover:underline"
    onClick={() => { if (!track.direct) void navigator.clipboard.writeText(resi).then(() => toast.success('Nomor resi disalin. Tempel di halaman kurir.')) }}>Lacak<ExternalLink className="size-3" /></a>
}

export function OrderShippingBox({ order }: { order: AdminOrder }) {
  const [dialog, setDialog] = useState<'pack' | 'cancel_shipment' | 'delivered' | 'return_received' | null>(null)
  const [restock, setRestock] = useState(true)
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
          <p className="font-medium">{shipment.courier}{shipment.resi ? <span className="font-mono"> · {shipment.resi}</span> : <span className="font-normal text-muted-foreground"> · tanpa resi</span>}<TrackLink {...shipment} /></p>
          <p className="text-muted-foreground">{shipment.items.map((i) => `${i.qty} × ${names.get(i.position)}`).join(', ')}</p>
          <p className="text-xs text-muted-foreground">{time.format(new Date(shipment.at))}{shipment.actor && ` · ${shipment.actor}`}</p>
        </div>
        {allowed('order.shipping') && <Button size="sm" variant="ghost" onClick={() => setEditing(shipment)}>Ubah Nomor Resi</Button>}
      </li>)}
    </ul>}
    {order.return && <div className="space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
      <p className="font-medium">Retur · {order.return.courier}{order.return.resi && <span className="font-mono"> · {order.return.resi}</span>}<TrackLink {...order.return} /></p>
      <p>{order.return.items.map((i) => `${i.qty} × ${names.get(i.position)}`).join(', ')}</p>
      {order.return.note && <p className="whitespace-pre-line text-amber-900/80">{order.return.note}</p>}
      <p className="text-xs text-amber-900/70">Dikirim {time.format(new Date(order.return.at))}{order.return.actor && ` · ${order.return.actor}`}
        {order.return.receivedAt !== null && ` · diterima ${time.format(new Date(order.return.receivedAt))}${order.return.restocked ? ', stok dikembalikan' : ''}`}</p>
    </div>}
    {allowed('order.shipping') && <div className="flex flex-wrap gap-2">
      {canShip(order.paymentStatus, s) && <Button size="sm" asChild><Link to={`/admin/order/fullfill/${encodeURIComponent(order.number)}`}>Kirim Barang</Link></Button>}
      {payable && s === 'unshipped' && <Button size="sm" variant="outline" onClick={() => setDialog('pack')}>Telah Dipacking</Button>}
      {s === 'shipped' && <Button size="sm" variant="outline" onClick={() => setDialog('delivered')}>Tandai Sampai</Button>}
      {canReturn(s) && <Button size="sm" variant="outline" asChild><Link to={`/admin/order/return/${encodeURIComponent(order.number)}`}>Retur Barang</Link></Button>}
      {s === 'return_sent' && <Button size="sm" onClick={() => setDialog('return_received')}>Retur Diterima</Button>}
      {(s === 'partial' || s === 'shipped') && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDialog('cancel_shipment')}>Batalkan Pengiriman</Button>}
    </div>}
    <ConfirmDialog open={dialog === 'pack'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel="Telah Dipacking"
      title="Tandai sudah dipacking?" description="Order pindah ke tab Sudah Dipacking." onConfirm={() => run({ action: 'pack' }, 'Ditandai sudah dipacking.')} />
    <ConfirmDialog open={dialog === 'delivered'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel="Tandai Sampai"
      title="Tandai semua barang sudah sampai?" description="Order menjadi Semua Sampai dan pindah ke tab Selesai." onConfirm={() => run({ action: 'delivered' }, 'Ditandai sampai.')} />
    <ConfirmDialog open={dialog === 'cancel_shipment'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel="Batalkan Pengiriman" destructive
      title="Batalkan pengiriman?" description="Semua catatan pengiriman dan resinya dihapus, dan status kembali ke Belum Dikirim. Stok tidak berubah."
      onConfirm={() => run({ action: 'cancel_shipment' }, 'Pengiriman dibatalkan.')} />
    <ConfirmDialog open={dialog === 'return_received'} onOpenChange={(open) => { if (!open) { setDialog(null); setRestock(true) } }} confirmLabel="Retur Diterima"
      title="Barang retur sudah diterima?" description="Status pengiriman menjadi Retur Diterima."
      onConfirm={() => run({ action: 'return_received', restock: restock && order.stockStatus === 'reduced' }, 'Retur diterima.')}>
      {order.stockStatus === 'reduced' ? <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={restock} onChange={(e) => setRestock(e.target.checked)} />Kembalikan Stok barang yang diretur</label>
        : <p className="text-sm text-muted-foreground">Stok order ini sudah tidak dikurangi, jadi tidak ada stok yang dikembalikan.</p>}
    </ConfirmDialog>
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

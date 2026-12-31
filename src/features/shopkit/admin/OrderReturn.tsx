/** @jsxImportSource react */
// Order > Retur Barang (`/admin/order/return/:number`, Berdu's address): Retur Semua or Sebagian of what was sent, the
// courier, the resi number, and a note. The order becomes Retur Dikirim; Retur Diterima is on the detail page.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { SHIPMENT_LIMITS, type AdminOrder } from '@/features/shopkit/order'
import { RequestError } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { NumberInput } from './NumberInput'
import { canReturn, sendShipping } from './OrderShipping'

export default function OrderReturn() {
  const { number = '' } = useParams()
  const navigate = useNavigate()
  const detailPath = `/admin/order/detail/${encodeURIComponent(number)}`
  const { data: order, error } = useQuery<AdminOrder>({ queryKey: [`/api/admin/shopkit/orders/${encodeURIComponent(number)}`], gcTime: 0, refetchOnWindowFocus: false })
  const [all, setAll] = useState(true)
  const [qty, setQty] = useState<Record<number, number | null>>({})
  const [courier, setCourier] = useState('')
  const [resi, setResi] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!order) return
    setCourier((c) => c || (order.shipments.at(-1)?.courier ?? ''))
    setQty(Object.fromEntries(order.items.map((i) => [i.position, i.shipped])))
  }, [order])
  const back = { to: detailPath, label: `#${number}` }
  if (error) return <div className="space-y-6"><PageHeader title="Retur Barang" back={back} /><EmptyState title="Order tidak ditemukan" description={error.message} /></div>
  if (!order) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  if (!canReturn(order.shippingStatus)) return <div className="space-y-6"><PageHeader title="Retur Barang" back={back} />
    <EmptyState title="Order ini tidak bisa diretur" description="Retur dibuat untuk barang yang sudah dikirim, satu kali per order." /></div>

  const sent = order.items.filter((i) => i.shipped > 0)
  async function submit() {
    setBusy(true); setErrors({})
    try {
      await sendShipping(number, { action: 'return', courier, resi, note, items: all ? null : sent.map((i) => ({ position: i.position, qty: qty[i.position] ?? 0 })) })
      toast.success('Retur dicatat.')
      await navigate(detailPath)
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 422) setErrors(((failure.data ?? {}) as { errors?: Record<string, string> }).errors ?? {})
      toast.error(failure instanceof Error && failure.message !== 'Permintaan gagal. Coba lagi.' ? failure.message : 'Periksa isian yang ditandai.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Retur Barang" back={back} description={`${order.buyer.name} mengirim barang kembali ke toko.`} />
    <div className="max-w-4xl space-y-6">
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div role="radiogroup" aria-label="Barang yang diretur" className="flex gap-2">
        {[[true, 'Retur Semua'], [false, 'Retur Sebagian']].map(([value, label]) => <Button key={String(value)} role="radio" aria-checked={all === value} size="sm"
          variant={all === value ? 'secondary' : 'ghost'} onClick={() => setAll(value as boolean)}>{label as string}</Button>)}
      </div>
      <ul className="divide-y rounded-lg border">
        {sent.map((item) => <li key={item.position} className="flex items-center gap-3 px-3 py-2 text-sm">
          <div className="min-w-0 flex-1"><p className="font-medium">{item.name}</p>
            <p className="text-muted-foreground">{[item.variant, item.sku && `SKU ${item.sku}`, `${item.shipped} dikirim`].filter(Boolean).join(' · ')}</p></div>
          {all ? <span className="tabular-nums">{item.shipped} pcs</span>
            : <div className="flex items-center gap-2"><NumberInput aria-label={`Jumlah retur ${item.name}`} className="h-8 w-20" value={qty[item.position] ?? null}
              onChange={(value) => setQty((q) => ({ ...q, [item.position]: value === null ? null : Math.min(value, item.shipped) }))} />
              <span className="text-muted-foreground">/ {item.shipped}</span></div>}
        </li>)}
      </ul>
      {errors.items && <p className="text-sm text-destructive" role="alert">{errors.items}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="courier">Kurir</Label>
          <Input id="courier" maxLength={SHIPMENT_LIMITS.courier} value={courier} aria-invalid={!!errors.courier} onChange={(e) => setCourier(e.target.value)} />
          {errors.courier && <p className="text-sm text-destructive">{errors.courier}</p>}</div>
        <div className="space-y-1.5"><Label htmlFor="resi">Nomor Resi</Label>
          <Input id="resi" maxLength={SHIPMENT_LIMITS.resi} placeholder="Boleh dikosongkan" value={resi} className="font-mono" onChange={(e) => setResi(e.target.value)} />
          {errors.resi && <p className="text-sm text-destructive">{errors.resi}</p>}</div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="note">Catatan</Label>
        <Textarea id="note" className="field-sizing-fixed" rows={2} maxLength={SHIPMENT_LIMITS.note} placeholder="Misalnya alasan retur" value={note} onChange={(e) => setNote(e.target.value)} />
        {errors.note && <p className="text-sm text-destructive">{errors.note}</p>}</div>
    </section>
    <div className="flex gap-2">
      <Button disabled={busy} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />}Retur Barang</Button>
      <Button variant="ghost" onClick={() => void navigate(detailPath)}>Batal</Button>
    </div>
    </div>
  </div>
}

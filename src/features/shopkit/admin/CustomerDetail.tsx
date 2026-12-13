/** @jsxImportSource react */
// Pelanggan > detail (`/admin/customer/:code/detail`): Ringkasan (contact, type, Total Belanja, tags, notes,
// addresses) and its orders.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Loader2, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CUSTOMER_TYPE_LABELS, type Customer } from '@/features/shopkit/customer'
import { rupiah } from '@/features/shopkit/format'
import type { PaymentStatus, ShippingStatus } from '@/features/shopkit/order'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { PaymentBadge, ShippingBadge } from './OrderStatus'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const back = { to: '/admin/customer', label: 'Pelanggan' }

export default function CustomerDetail() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const [deleting, setDeleting] = useState(false)
  const { data: c, error } = useQuery<Customer>({ queryKey: [`/api/admin/shopkit/customers/${code}`] })
  if (error) return <div className="space-y-6"><PageHeader title="Pelanggan" back={back} /><EmptyState title="Pelanggan tidak ditemukan" description={error.message} /></div>
  if (!c) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const name = `${c.firstName} ${c.lastName}`.trim()
  return <div className="space-y-6">
    <PageHeader title={name} back={back} description={`${c.code} · terdaftar ${time.format(new Date(c.createdAt))}`}
      actions={<div className="flex gap-2">
        <Button variant="outline" asChild><Link to={`/admin/customer/${c.code}/edit`}><Pencil />Edit</Link></Button>
        <Button variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}><Trash2 />Hapus</Button></div>} />
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <section className="rounded-xl border bg-card">
        <h2 className="border-b px-4 py-3 font-medium">Order ({c.orderCount})</h2>
        {c.orders.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Belum ada order.</p> : <ul className="divide-y">
          {c.orders.map((o) => <li key={o.number} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <div><Link className="font-medium hover:text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(o.number)}`}>#{o.number}</Link>
              <p className="text-xs text-muted-foreground">{time.format(new Date(o.created_at))}</p></div>
            <div className="flex flex-wrap items-center gap-2"><PaymentBadge status={o.payment_status as PaymentStatus} /><ShippingBadge status={o.shipping_status as ShippingStatus} />
              <span className="w-28 text-right tabular-nums">{o.total === null ? 'Menunggu ongkir' : rupiah(o.total)}</span></div>
          </li>)}
        </ul>}
      </section>
      <aside className="space-y-4 rounded-xl border bg-card p-4 text-sm">
        <Fact label="Tipe"><Badge variant={c.type === 'login' ? 'default' : 'secondary'}>{CUSTOMER_TYPE_LABELS[c.type]}</Badge></Fact>
        <Fact label="Total Belanja"><span className="text-base font-semibold tabular-nums">{rupiah(c.totalSpent)}</span><p className="text-xs text-muted-foreground">Dari order yang sudah terbayar.</p></Fact>
        <Fact label="Kontak"><p>{c.email || '–'}</p><p>{c.phone || '–'}</p><p className="text-muted-foreground">{c.newsletter ? 'Berlangganan newsletter' : 'Tidak berlangganan newsletter'}</p></Fact>
        {c.tags.length > 0 && <Fact label="Tags"><div className="flex flex-wrap gap-1">{c.tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}</div></Fact>}
        {c.notes && <Fact label="Catatan"><p className="whitespace-pre-line">{c.notes}</p></Fact>}
        <Fact label="Alamat">{c.addresses.length === 0 ? <p className="text-muted-foreground">Belum ada alamat.</p> : <ul className="space-y-3">
          {c.addresses.map((a) => <li key={a.id}><p className="font-medium">{a.name}{a.phone && <span className="font-normal text-muted-foreground"> · {a.phone}</span>}</p>
            <p>{a.address}</p><p className="text-muted-foreground">{a.region}{a.postalCode && ` ${a.postalCode}`}</p></li>)}
        </ul>}</Fact>
      </aside>
    </div>
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive title={`Hapus ${name}?`} confirmLabel="Hapus"
      description="Alamat pelanggan ikut terhapus. Order-ordernya tetap ada, tanpa pelanggan."
      onConfirm={async () => { await request(`/api/admin/shopkit/customers/${c.code}`, 'DELETE'); toast.success('Pelanggan dihapus.'); await navigate(back.to) }} />
  </div>
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-1 text-xs text-muted-foreground">{label}</p>{children}</div>
}

/** @jsxImportSource react */
// Pelanggan > detail (`/admin/customer/:code/detail`): Ringkasan (contact, type, Total Belanja, tags, notes,
// addresses) and its orders.
import { allowed } from '../access-client'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { KeyRound, Loader2, LogIn, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CUSTOMER_EVENT_LABELS, CUSTOMER_TYPE_LABELS, PASSWORD_MIN, type Customer } from '@/features/shopkit/customer'
import { rupiah } from '@/features/shopkit/format'
import type { PaymentStatus, ShippingStatus } from '@/features/shopkit/order'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request, RequestError } from '@/ui/shared'
import { PaymentBadge, ShippingBadge } from './OrderStatus'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const back = { to: '/admin/customer', label: 'Pelanggan' }

export default function CustomerDetail() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const [deleting, setDeleting] = useState(false)
  const [password, setPassword] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState('')
  const { data: c, error } = useQuery<Customer>({ queryKey: [`/api/admin/shopkit/customers/${code}`] })
  if (error) return <div className="space-y-6"><PageHeader title="Pelanggan" back={back} /><EmptyState title="Pelanggan tidak ditemukan" description={error.message} /></div>
  if (!c) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const name = `${c.firstName} ${c.lastName}`.trim()
  return <div className="space-y-6">
    <PageHeader title={name} back={back} description={`${c.code} · terdaftar ${time.format(new Date(c.createdAt))}`}
      actions={<div className="flex flex-wrap gap-2">
        {allowed('customer.login') && <><Button variant="outline" onClick={() => void loginAs(c.code)}><LogIn />Login Sebagai Pelanggan</Button>
        <Button variant="outline" onClick={() => { setPassword(''); setPasswordError('') }}><KeyRound />Ubah Password</Button></>}
        {allowed('customer.edit') && <Button variant="outline" asChild><Link to={`/admin/customer/${c.code}/edit`}><Pencil />Edit</Link></Button>}
        {allowed('customer.delete') && <Button variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}><Trash2 />Hapus</Button>}</div>} />
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-6"><section className="rounded-xl border bg-card">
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
      {c.events.length > 0 && <section className="rounded-xl border bg-card">
        <h2 className="border-b px-4 py-3 font-medium">Riwayat</h2>
        <ol className="space-y-3 p-4 text-sm">{c.events.map((e, i) => <li key={i}>
          <p className="font-medium">{CUSTOMER_EVENT_LABELS[e.type] ?? e.type}{e.actor && <span className="font-normal text-muted-foreground"> · {e.actor}</span>}</p>
          {e.detail && <p>{e.detail}</p>}<p className="text-xs text-muted-foreground">{time.format(new Date(e.at))}</p>
        </li>)}</ol>
      </section>}</div>
      <aside className="space-y-4 rounded-xl border bg-card p-4 text-sm lg:sticky lg:top-20 lg:self-start">
        <Fact label="Tipe"><Badge variant={c.type === 'login' ? 'default' : 'secondary'}>{CUSTOMER_TYPE_LABELS[c.type]}</Badge></Fact>
        <Fact label="Grup Reseller">{c.resellerGroup ? <Badge variant="outline">{c.resellerGroup.name}</Badge> : <span className="text-muted-foreground">Bukan reseller</span>}</Fact>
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
    <ConfirmDialog open={password !== null} onOpenChange={(open) => { if (!open) setPassword(null) }} title={`Ubah password ${name}`} confirmLabel="Simpan Password"
      description="Pelanggan menjadi Bisa Login dan perlu masuk lagi di semua perangkat. Beri tahu password ini kepadanya."
      onConfirm={async () => {
        try {
          await request(`/api/admin/shopkit/customers/${c.code}/password`, 'PUT', { password })
          toast.success('Password pelanggan disimpan.'); setPassword(null)
        } catch (failure) {
          const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
          setPasswordError(fields?.password ?? (failure instanceof Error ? failure.message : 'Gagal menyimpan.'))
          throw failure
        }
      }}>
      <div className="space-y-1.5"><Label htmlFor="customer-password">Password baru</Label>
        <Input id="customer-password" type="text" autoComplete="off" value={password ?? ''} onChange={(e) => { setPassword(e.target.value); setPasswordError('') }} />
        {passwordError ? <p className="text-sm text-destructive">{passwordError}</p> : <p className="text-xs text-muted-foreground">Minimal {PASSWORD_MIN} karakter.</p>}</div>
    </ConfirmDialog>
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive title={`Hapus ${name}?`} confirmLabel="Hapus"
      description="Alamat pelanggan ikut terhapus. Order-ordernya tetap ada, tanpa pelanggan."
      onConfirm={async () => { await request(`/api/admin/shopkit/customers/${c.code}`, 'DELETE'); toast.success('Pelanggan dihapus.'); await navigate(back.to) }} />
  </div>
}

/** Opens the storefront in a new tab, signed in as the customer (this browser's customer session is replaced). */
async function loginAs(code: string) {
  const tab = window.open('', '_blank')
  try {
    const { url } = await request<{ url: string }>(`/api/admin/shopkit/customers/${code}/login-as`, 'POST')
    if (tab) tab.location.href = url; else window.location.href = url
  } catch (failure) { tab?.close(); toast.error(failure instanceof Error ? failure.message : 'Gagal masuk sebagai pelanggan.') }
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-1 text-xs text-muted-foreground">{label}</p>{children}</div>
}

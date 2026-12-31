/** @jsxImportSource react */
// Order > Tertinggal (`/admin/order/abandoned`): checkouts with an email or phone that did not become orders. Staff can
// follow up on WhatsApp or send the recovery link; one reminder email goes out by itself after the chosen delay.
import { allowed } from '../access-client'
import { AdminLink } from './RequireAccess'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, MessageCircle, ShoppingCart, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AbandonedCheckout } from '@/features/shopkit/abandoned-cart'
import { ABANDONED_REMINDER } from '@/features/shopkit/contract'
import { rupiah, whatsappLink } from '@/features/shopkit/format'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { Select } from './fields'
import { ORDER_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/abandoned'
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function AbandonedList() {
  const { data } = useQuery<{ items: AbandonedCheckout[]; reminder: string }>({ queryKey: [API] })
  const [removing, setRemoving] = useState<AbandonedCheckout | null>(null)
  const link = (a: AbandonedCheckout) => `${location.origin}${a.recoverUrl}`
  async function setReminder(reminder: string) {
    try { await request(API, 'PUT', { reminder }); toast.success('Pengaturan disimpan.') }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') }
  }
  return <div className="space-y-6">
    <PageHeader title="Checkout Tertinggal" description="Pembeli yang sudah mengisi email atau nomor WhatsApp di checkout tetapi belum membuat pesanan. Hilang sendiri begitu mereka memesan, atau setelah 30 hari." />
    <SectionNav links={ORDER_LINKS} label="Menu order" />
    {data && allowed('order.settings') && <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <span className="font-medium">Email pengingat</span>
      <div className="w-48"><Select id="reminder" value={data.reminder} options={ABANDONED_REMINDER} onChange={(v) => void setReminder(v)} /></div>
      <span className="text-muted-foreground">setelah perubahan terakhir, sekali saja. Atur isinya di <AdminLink to="/admin/store/email" className="underline">Template Email</AdminLink> (Checkout Tertinggal).</span>
    </div>}
    {data && !data.items.length && <EmptyState icon={ShoppingCart} title="Tidak ada checkout tertinggal" description="Checkout tercatat setelah pembeli mengisi data dan menekan Lanjut." />}
    {data && data.items.length > 0 && <ul className="divide-y rounded-xl border bg-card">{data.items.map((a) => {
      const wa = whatsappLink(a.phone, `Halo${a.name ? ` ${a.name}` : ''}, pesananmu belum selesai. Lanjutkan checkout di sini: ${link(a)}`)
      return <li key={a.id} className="flex flex-wrap items-start gap-4 px-4 py-3">
        <div className="min-w-48 flex-1 space-y-0.5">
          <p className="font-medium">{a.customer ? <AdminLink to={`/admin/customer/${a.customer.code}/detail`} className="hover:underline">{a.name || a.customer.name}</AdminLink> : a.name || 'Tanpa nama'}</p>
          <p className="text-sm text-muted-foreground">{[a.email, a.phone].filter(Boolean).join(' · ')}</p>
          <p className="text-xs text-muted-foreground">{time.format(a.updatedAt)} · {a.remindedAt ? `Pengingat terkirim ${time.format(a.remindedAt)}` : a.email ? 'Pengingat belum dikirim' : 'Tanpa email: tidak ada pengingat'}</p>
        </div>
        <div className="min-w-48 flex-1 text-sm">
          {a.items.map((i, k) => <p key={k}>{i.qty} × {i.name}{i.variant && <span className="text-muted-foreground"> ({i.variant})</span>}</p>)}
          <p className="mt-0.5 font-medium tabular-nums">{rupiah(a.subtotal)}</p>
        </div>
        <div className="flex gap-1">
          {wa && <Button size="sm" variant="outline" asChild><a href={wa} target="_blank" rel="noopener"><MessageCircle />WhatsApp</a></Button>}
          <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(link(a)).then(() => toast.success('Link pemulihan disalin.'))}><Copy />Salin Link</Button>
          {allowed('order.edit') && <Button size="icon" variant="ghost" className="size-8 text-destructive" aria-label="Hapus" onClick={() => setRemoving(a)}><Trash2 /></Button>}
        </div>
      </li>
    })}</ul>}
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title="Hapus checkout tertinggal ini?" description="Link pemulihannya ikut tidak berlaku."
      onConfirm={async () => { await request(`${API}/${removing!.id}`, 'DELETE'); toast.success('Dihapus.') }} />
  </div>
}

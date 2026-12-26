/** @jsxImportSource react */
// /admin/pesanan (SPEC 10): tabs by status, search, date and product filters, the order's detail with its timeline and
// note, confirm, reject, cancel, resend, and CSV export. The filters live in the URL, so a reload keeps them.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Package } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList, useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import {
  actionsFor, addonsText, METHOD_LABELS, ORDER_PAGE_SIZE, ORDER_TABS, readOrderFilter, STATUS_LABELS, type OrderAction, type OrderDetail, type OrderList,
  type OrderStatus, type OrderTab,
} from '../order'
import { MAIL_REASONS } from '../mail-reason'
import { rp } from '../product'

const API = '/api/admin/kios/pesanan'
const VARIANT: Record<OrderStatus, 'warning' | 'secondary' | 'success' | 'destructive' | 'outline'> = {
  pending: 'secondary', reported: 'warning', paid: 'success', cancelled: 'destructive', expired: 'outline',
}
export const StatusBadge = ({ status }: { status: OrderStatus }) => <Badge variant={VARIANT[status]}>{STATUS_LABELS[status]}</Badge>
const time = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const ACTION: Record<OrderAction, { label: string; done: string; confirm?: { title: string; description: string; destructive?: boolean } }> = {
  confirm: { label: 'Konfirmasi Lunas', done: 'Pesanan lunas. Email akses sedang dikirim ke pembeli.', confirm: {
    title: 'Konfirmasi pembayaran?', description: 'Pastikan transfer dengan nominal ini sudah masuk ke rekening. Pembeli langsung mendapat akses produk.' } },
  reject: { label: 'Tolak', done: 'Laporan transfer ditolak.', confirm: {
    title: 'Tolak laporan transfer?', description: 'Pesanan kembali menunggu pembayaran, dan kedaluwarsa jika tidak dibayar sampai batas waktunya.' } },
  cancel: { label: 'Batalkan', done: 'Pesanan dibatalkan.', confirm: {
    title: 'Batalkan pesanan?', description: 'Stok dikembalikan. Pesanan yang dibatalkan tidak bisa dibuka lagi.', destructive: true } },
  resend: { label: 'Kirim ulang email', done: 'Email sedang dikirim ulang.' },
}

function OrderDrawer({ number, onClose }: { number: string | null; onClose: () => void }) {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['kios-order', number], queryFn: () => request<OrderDetail>(`${API}/${number}`), enabled: !!number,
    // The email goes out after the answer: look again until its result is known.
    refetchInterval: (q) => (q.state.data?.mail?.state === 'waiting' ? 3000 : false) })
  const order = query.data
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState<OrderAction | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setNote(order?.note ?? '') }, [order?.number, order?.note])

  const refresh = (next: OrderDetail) => {
    client.setQueryData(['kios-order', number], next)
    void client.invalidateQueries({ queryKey: ['kios-orders'] })
  }
  async function run(action: OrderAction) {
    refresh(await request<OrderDetail>(`${API}/${number}/aksi`, 'POST', { action }))
    toast.success(ACTION[action].done)
  }
  async function saveNote() {
    if (!order || note.trim() === order.note) return
    setBusy(true)
    try { refresh(await request<OrderDetail>(`${API}/${number}`, 'PATCH', { note })); toast.success('Catatan disimpan.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { setBusy(false) }
  }
  const actions = order ? actionsFor(order.status, order.method) : []
  const asked = asking ? ACTION[asking].confirm : undefined

  return <>
    <DetailDrawer open={!!number} onOpenChange={(open) => { if (!open) onClose() }} loading={query.isPending} error={query.error?.message}
      onRetry={() => void query.refetch()} title={`Pesanan ${number ?? ''}`} status={order && <StatusBadge status={order.status} />}
      subtitle={order && time.format(order.createdAt)}
      actions={actions.map((action) => <Button key={action} size="sm" variant={action === 'confirm' ? 'default' : action === 'cancel' ? 'destructive' : 'outline'}
        onClick={() => (ACTION[action].confirm ? setAsking(action) : void run(action).catch((e: Error) => toast.error(e.message)))}>{ACTION[action].label}</Button>)}>
      {order && <div className="space-y-6">
        {order.report && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          Dilaporkan transfer oleh <b>{order.report.sender}</b> dari {order.report.bank}, {time.format(order.report.at)}.
        </p>}
        {order.stockShort > 0 && <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          Stok kurang {order.stockShort} saat pembayaran diterima. Periksa stok produk.
        </p>}
        {(order.mail?.state === 'retrying' || order.mail?.state === 'failed') && <div role="status" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <p className="font-medium">Email ke pembeli belum terkirim</p>
          <p>{MAIL_REASONS[order.mail.reason ?? 'other']}</p>
          <p>{order.mail.state === 'retrying' ? 'Aplikasi mencoba lagi secara otomatis.'
            : order.mail.reason === 'recipient' ? 'Hubungi pembeli dengan cara lain, misalnya lewat telepon jika ada.'
            : actions.includes('resend') ? 'Setelah email berfungsi, tekan "Kirim ulang email".' : 'Aplikasi sudah berhenti mencoba.'} <Link className="underline" to="/admin/settings">Buka Pengaturan</Link></p>
        </div>}
        <DetailList>
          <DetailItem label="Email">{order.email}</DetailItem>
          <DetailItem label="Nama">{order.name || '—'}</DetailItem>
          {order.phone && <DetailItem label="Telepon">{order.phone}</DetailItem>}
          <DetailItem label="Produk">{order.items.map((i) => `${i.title} × ${i.quantity}`).join(', ')}</DetailItem>
          {order.addons.length > 0 && <DetailItem label="Add-on">{addonsText(order.addons)}</DetailItem>}
          <DetailItem label="Subtotal">{rp(order.subtotal)}</DetailItem>
          {order.flashSale && <DetailItem label="Harga"><Badge variant="secondary">Flash Sale</Badge></DetailItem>}
          {order.discount > 0 && <DetailItem label="Diskon">{rp(order.discount)}{order.voucherCode && ` (${order.voucherCode})`}</DetailItem>}
          {order.uniqueCode > 0 && <DetailItem label="Kode unik">{order.uniqueCode}</DetailItem>}
          <DetailItem label="Total"><b>{order.total ? rp(order.total) : 'Gratis'}</b></DetailItem>
          <DetailItem label="Cara bayar">{METHOD_LABELS[order.method]}{order.bank && ` ke ${order.bank.bank} ${order.bank.number}`}</DetailItem>
          {order.expiresAt && order.status === 'pending' && <DetailItem label="Batas bayar">{time.format(order.expiresAt)}</DetailItem>}
          {order.paidAt && <DetailItem label="Dibayar">{time.format(order.paidAt)}</DetailItem>}
          {order.mail && order.mail.state !== 'retrying' && order.mail.state !== 'failed' && <DetailItem label="Email pesanan">{order.mail.state === 'sent' ? `Terkirim ${time.format(order.mail.at)}` : 'Sedang dikirim...'}</DetailItem>}
          {order.answers.map((a, i) => <DetailItem key={i} label={a.label} wide>{a.answer || '—'}</DetailItem>)}
        </DetailList>
        <div className="space-y-2">
          <Label htmlFor="order-note">Catatan</Label>
          <Textarea id="order-note" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Hanya terlihat oleh Anda." />
          <Button size="sm" variant="outline" disabled={busy || note.trim() === order.note} onClick={() => void saveNote()}>Simpan catatan</Button>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Riwayat</p>
          <ol className="space-y-2 border-l pl-4 text-sm">
            {order.events.map((e, i) => <li key={i}><p>{e.detail}</p><p className="text-xs text-muted-foreground">{time.format(e.at)}</p></li>)}
          </ol>
        </div>
      </div>}
    </DetailDrawer>
    {asked && <ConfirmDialog open={!!asking} onOpenChange={(open) => { if (!open) setAsking(null) }} title={asked.title} description={asked.description}
      confirmLabel={ACTION[asking!].label} destructive={asked.destructive} onConfirm={() => run(asking!)} />}
  </>
}

export default function Pesanan() {
  const [params, setParams] = useSearchParams()
  const filter = readOrderFilter(params)
  const view = useViewParam('order')
  const [q, setQ] = useState(filter.q)
  const set = (changes: Record<string, string | number | null>) => setParams((current) => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) { if (value === null || value === '' || value === 'all') next.delete(key); else next.set(key, String(value)) }
    if (!('page' in changes)) next.delete('page')
    return next
  })
  const query = new URLSearchParams(Object.entries({ tab: filter.tab, q: filter.q, product: filter.product ?? '', from: filter.from, to: filter.to, page: filter.page })
    .filter(([, v]) => v !== '' && v !== 'all' && v !== 1).map(([k, v]) => [k, String(v)])).toString()
  const list = useQuery({ queryKey: ['kios-orders', query], queryFn: () => request<OrderList>(`${API}?${query}`), placeholderData: keepPreviousData })
  const data = list.data
  const pages = data ? Math.max(1, Math.ceil(data.total / ORDER_PAGE_SIZE)) : 1
  const filtered = filter.q || filter.product || filter.from || filter.to

  return <div className="space-y-6">
    <PageHeader title="Pesanan" description="Semua pembelian dari toko."
      actions={<Button variant="outline" asChild><a href={`${API}/csv?${query}`} download><Download />Ekspor CSV</a></Button>} />
    <div className="flex max-w-full overflow-x-auto">
      <div role="tablist" aria-label="Status" className="inline-flex h-9 items-center rounded-lg bg-muted p-[3px] text-muted-foreground">
        {(Object.keys(ORDER_TABS) as OrderTab[]).map((tab) => <button key={tab} type="button" role="tab" aria-selected={filter.tab === tab}
          onClick={() => set({ tab })} className={cn('inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium',
            filter.tab === tab && 'bg-background text-foreground shadow-sm')}>
          {ORDER_TABS[tab].label}{data && data.counts[tab] > 0 && <span className="text-xs tabular-nums opacity-70">{data.counts[tab]}</span>}
        </button>)}
      </div>
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <form className="w-full sm:w-64" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() }) }}>
        <Input type="search" placeholder="Cari nomor atau email" aria-label="Cari nomor atau email" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => set({ q: q.trim() })} />
      </form>
      <select aria-label="Produk" className="h-9 rounded-md border bg-transparent px-3 text-sm" value={filter.product ?? ''} onChange={(e) => set({ product: e.target.value })}>
        <option value="">Semua produk</option>
        {data?.products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">Dari
        <Input type="date" className="w-auto" value={filter.from} onChange={(e) => set({ from: e.target.value })} /></label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">Sampai
        <Input type="date" className="w-auto" value={filter.to} onChange={(e) => set({ to: e.target.value })} /></label>
      {filtered && <Button variant="ghost" size="sm" onClick={() => { setQ(''); set({ q: null, product: null, from: null, to: null }) }}>Hapus filter</Button>}
    </div>
    {list.isPending ? <p className="text-sm text-muted-foreground">Memuat...</p>
      : list.error ? <p className="text-sm text-destructive">{list.error.message}</p>
      : !data?.items.length ? <EmptyState icon={Package} title={filtered || filter.tab !== 'all' ? 'Tidak ada pesanan yang cocok.' : 'Belum ada pesanan.'}
        description={filtered || filter.tab !== 'all' ? undefined : 'Pesanan dari halaman checkout produk muncul di sini.'} />
      : <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground"><tr>
            <th className="px-4 py-3 font-medium">Nomor</th><th className="px-4 py-3 font-medium">Pembeli</th><th className="hidden px-4 py-3 font-medium md:table-cell">Produk</th>
            <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">Total</th><th className="hidden px-4 py-3 font-medium sm:table-cell">Status</th>
          </tr></thead>
          <tbody>{data.items.map((o) => <tr key={o.number} className="cursor-pointer border-b last:border-0 hover:bg-muted/50" onClick={() => view.open(o.number)}>
            <td className="whitespace-nowrap px-4 py-3"><button type="button" className="font-medium hover:underline" onClick={(e) => { e.stopPropagation(); view.open(o.number) }}>{o.number}</button>
              <p className="text-xs text-muted-foreground">{time.format(o.createdAt)}</p>
              <div className="mt-1.5 flex items-center gap-2 sm:hidden"><StatusBadge status={o.status} /><span className="tabular-nums">{o.total ? rp(o.total) : 'Gratis'}</span></div></td>
            <td className="max-w-48 truncate px-4 py-3 align-top sm:align-middle">{o.email}{o.name && <p className="truncate text-xs text-muted-foreground">{o.name}</p>}</td>
            <td className="hidden max-w-56 truncate px-4 py-3 md:table-cell">{o.title}{o.quantity > 1 && ` × ${o.quantity}`}{o.addons.length > 0 && <p className="truncate text-xs text-muted-foreground">+ {o.addons.map((a) => a.name).join(', ')}</p>}</td>
            <td className="hidden whitespace-nowrap px-4 py-3 text-right tabular-nums sm:table-cell">{o.total ? rp(o.total) : 'Gratis'}</td>
            <td className="hidden px-4 py-3 sm:table-cell"><StatusBadge status={o.status} /></td>
          </tr>)}</tbody>
        </table>
      </div>}
    {data && pages > 1 && <div className="flex items-center justify-end gap-2 text-sm">
      <span className="text-muted-foreground">Halaman {filter.page} dari {pages}</span>
      <Button variant="outline" size="sm" disabled={filter.page <= 1} onClick={() => set({ page: filter.page - 1 })}>Sebelumnya</Button>
      <Button variant="outline" size="sm" disabled={filter.page >= pages} onClick={() => set({ page: filter.page + 1 })}>Berikutnya</Button>
    </div>}
    <OrderDrawer number={view.id} onClose={view.close} />
  </div>
}

/** @jsxImportSource react */
// Produk > Ulasan (`/admin/product/review`): every review, newest first. Staff hide one with a reason, show it again, or
// reply; they never write one or change its stars or text.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Eye, EyeOff, MessageSquareText, Reply, Star } from 'lucide-react'
import { toast } from 'sonner'
import { HIDDEN_NAME, HIDE_REASONS, REVIEW_LIMITS, type AdminReview, type HideReason, type ReviewAction, type ReviewList } from '@/features/shopkit/review'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { getPublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { allowed } from '../access-client'
import { Field, Select } from './fields'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/reviews'
const TABS = [{ value: '', label: 'Semua' }, { value: 'shown', label: 'Tampil' }, { value: 'hidden', label: 'Disembunyikan' }]
const RATINGS = [{ value: '', label: 'Semua bintang' }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} bintang` }))]
const EXTRA = ['status', 'rating', 'product'] as const
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function Reviews() {
  const on = getPublicSettings()['shopkit.reviews'] === true
  return <div className="space-y-6">
    <PageHeader title="Ulasan" description="Ulasan pembeli langsung tampil di toko. Sembunyikan yang melanggar, atau balas." />
    <SectionNav links={PRODUCT_LINKS} label="Menu produk" />
    {on ? <List /> : <EmptyState icon={MessageSquareText} title="Rating & Review tidak aktif" description="Aktifkan di Pengaturan > General, kotak Fitur." />}
  </div>
}

function List() {
  const table = useDataTable<AdminReview>({ endpoint: API, defaultSort: '-created', extra: EXTRA })
  const data = table.data as ReviewList | undefined
  const [open, setOpen] = useState<{ review: AdminReview; what: 'hide' | 'reply' } | null>(null)
  const { status, rating, product } = table.extra
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / table.state.size)), page = table.state.page

  async function show(review: AdminReview) {
    try { await request(`${API}/${review.id}`, 'POST', { action: 'show' } satisfies ReviewAction); toast.success('Ulasan tampil lagi.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menampilkan ulasan.') }
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label="Status ulasan" className="-mx-1 flex gap-1 overflow-x-auto px-1">
        {TABS.map((t) => <Button key={t.value} role="tab" aria-selected={status === t.value} size="sm" className="shrink-0" variant={status === t.value ? 'secondary' : 'ghost'}
          onClick={() => table.setExtra({ status: t.value })}>{t.label}</Button>)}
      </div>
      <div className="grid w-full grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto [&>*]:min-w-0 sm:[&>*]:max-w-60">
        <Select id="rating" aria-label="Bintang" value={rating ?? ''} options={RATINGS} onChange={(value) => table.setExtra({ rating: value })} />
        <Select id="product" aria-label="Produk" value={product ?? ''} options={[{ value: '', label: 'Semua produk' }, ...(data?.products ?? []).map((p) => ({ value: p.code, label: p.name }))]} onChange={(value) => table.setExtra({ product: value })} />
      </div>
    </div>
    {table.error && <p role="alert" className="text-sm text-destructive">{table.error}</p>}
    {!data && !table.error && <Skeleton className="h-40 w-full" />}
    {data && !data.items.length && <EmptyState icon={MessageSquareText} title={status || rating || product ? 'Tidak ada ulasan yang cocok' : 'Belum ada ulasan'}
      description={status || rating || product ? undefined : 'Pembeli bisa memberi ulasan di halaman invoice setelah pesanannya sampai.'} />}
    <ul className={cn('space-y-3 transition-opacity', data && table.loading && 'opacity-60')}>
      {data?.items.map((r) => <Row key={r.id} review={r} onHide={() => setOpen({ review: r, what: 'hide' })} onReply={() => setOpen({ review: r, what: 'reply' })} onShow={() => void show(r)} />)}
    </ul>
    {pages > 1 && <nav aria-label="Halaman" className="flex items-center justify-end gap-3 text-sm text-muted-foreground">
      <span aria-live="polite">Halaman {page} dari {pages}</span>
      <div className="flex gap-1">
        <Button variant="outline" size="icon" className="size-8" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => table.update({ page: page - 1 })}><ChevronLeft /></Button>
        <Button variant="outline" size="icon" className="size-8" aria-label="Halaman berikutnya" disabled={page >= pages} onClick={() => table.update({ page: page + 1 })}><ChevronRight /></Button>
      </div>
    </nav>}
    {open?.what === 'hide' && <HideDialog review={open.review} onClose={() => setOpen(null)} />}
    {open?.what === 'reply' && <ReplyDialog review={open.review} onClose={() => setOpen(null)} />}
  </div>
}

function Row({ review: r, onHide, onShow, onReply }: { review: AdminReview; onHide: () => void; onShow: () => void; onReply: () => void }) {
  return <li className="space-y-3 rounded-xl border bg-card p-4">
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span role="img" aria-label={`${r.rating} dari 5 bintang`} className="inline-flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className={cn('size-4', n <= r.rating ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/40')} />)}</span>
        <span className="min-w-0 break-words font-medium">{r.name || HIDDEN_NAME}</span>
        {r.hidden && <Badge variant="outline">Disembunyikan</Badge>}
      </div>
      <p className="text-xs text-muted-foreground">
        {allowed('product.view') ? <Link to={`/admin/product/detail/${r.product}`} className="hover:text-foreground hover:underline">{r.productName}</Link> : r.productName}
        {' · '}{allowed('order.view') ? <Link to={`/admin/order/detail/${encodeURIComponent(r.order)}`} className="hover:text-foreground hover:underline">#{r.order}</Link> : `#${r.order}`}
        {' · '}{date.format(r.at)}
      </p>
    </div>
    {r.body ? <p className="whitespace-pre-line break-words text-sm">{r.body}</p> : <p className="text-sm text-muted-foreground">Tanpa tulisan.</p>}
    {r.reply && <div className="rounded-lg bg-muted px-3 py-2 text-sm"><p className="font-medium">Balasan toko</p><p className="whitespace-pre-line break-words">{r.reply}</p></div>}
    {r.hidden && <p className="text-xs text-muted-foreground">Disembunyikan{r.hidden.by && ` oleh ${r.hidden.by}`} · {date.format(r.hidden.at)} · Alasan: {HIDE_REASONS[r.hidden.reason]}</p>}
    {allowed('review.moderate') && <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={onReply}><Reply />{r.reply ? 'Ubah Balasan' : 'Balas'}</Button>
      {r.hidden ? <Button size="sm" variant="outline" onClick={onShow}><Eye />Tampilkan</Button> : <Button size="sm" variant="ghost" onClick={onHide}><EyeOff />Sembunyikan</Button>}
    </div>}
  </li>
}

/** Sends one action; its field error stays in the dialog. */
function useAction(id: number, onClose: () => void) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(input: object, done: string) {
    setBusy(true); setError('')
    try { await request(`${API}/${id}`, 'POST', input); toast.success(done); onClose() } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      setError(fields ? Object.values(fields)[0]! : failure instanceof Error ? failure.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }
  return { error, busy, run }
}

function HideDialog({ review, onClose }: { review: AdminReview; onClose: () => void }) {
  const [reason, setReason] = useState<HideReason | null>(null)
  const { error, busy, run } = useAction(review.id, onClose)
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="min-w-0 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Sembunyikan ulasan ini?</DialogTitle>
        <DialogDescription>Ulasan dan bintangnya hilang dari toko. Pembeli diberi tahu di halaman invoice. Rating rendah saja bukan alasan untuk menyembunyikan.</DialogDescription>
      </DialogHeader>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-medium">Alasan</legend>
        {(Object.keys(HIDE_REASONS) as HideReason[]).map((key) => <label key={key} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-2 text-sm hover:bg-muted">
          <input type="radio" name="reason" value={key} checked={reason === key} onChange={() => setReason(key)} className="size-4 accent-primary" />{HIDE_REASONS[key]}</label>)}
      </fieldset>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Batal</Button>
        <Button variant="destructive" disabled={busy} onClick={() => void run({ action: 'hide', reason }, 'Ulasan disembunyikan.')}>Sembunyikan</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function ReplyDialog({ review, onClose }: { review: AdminReview; onClose: () => void }) {
  const [reply, setReply] = useState(review.reply)
  const { error, busy, run } = useAction(review.id, onClose)
  const send = (text: string) => void run({ action: 'reply', reply: text }, text.trim() ? 'Balasan tersimpan.' : 'Balasan dihapus.')
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="min-w-0 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Balas ulasan {review.name || HIDDEN_NAME}</DialogTitle>
        <DialogDescription>Balasan tampil di bawah ulasan dan bisa dibaca siapa saja.</DialogDescription>
      </DialogHeader>
      <Field id="reply" label="Balasan" error={error || undefined}><Textarea id="reply" className="field-sizing-fixed" rows={4} maxLength={REVIEW_LIMITS.reply} value={reply} onChange={(event) => setReply(event.target.value)} /></Field>
      <DialogFooter>
        {review.reply && <Button variant="ghost" className="text-destructive hover:text-destructive sm:mr-auto" disabled={busy} onClick={() => send('')}>Hapus Balasan</Button>}
        <Button variant="outline" onClick={onClose}>Batal</Button>
        <Button disabled={busy || !reply.trim()} onClick={() => send(reply)}>Simpan</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

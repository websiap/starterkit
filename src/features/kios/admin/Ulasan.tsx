/** @jsxImportSource react */
// /admin/ulasan (SPEC 19): buyers' reviews. The creator hides, shows, and replies; stars and text are the buyer's.
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Eye, EyeOff, MessageSquareReply, Star } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { HIDDEN_NAME, readReviewFilter, REVIEW_LIMITS, REVIEW_TABS, type AdminReview, type ReviewList, type ReviewTab } from '../review'

const API = '/api/admin/kios/ulasan'
const SELECT = 'h-9 max-w-full rounded-md border bg-transparent px-3 text-sm'
const day = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })

function Review({ review: r }: { review: AdminReview }) {
  const [reply, setReply] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function change(body: { hidden?: boolean; reply?: string }, done: string) {
    setBusy(true)
    try { await request(`${API}/${r.id}`, 'PATCH', body); toast.success(done); setReply(null) } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return <li className={cn('space-y-2 rounded-xl border bg-card p-4', r.hidden && 'opacity-70')}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="flex" role="img" aria-label={`${r.rating} dari 5 bintang`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn('size-4', n <= r.rating ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/40')} />)}</span>
      <span className="font-medium [overflow-wrap:anywhere]">{r.name || HIDDEN_NAME}</span>
      {r.hidden && <Badge variant="outline">Disembunyikan</Badge>}
    </div>
    {r.body && <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{r.body}</p>}
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.title} · {day.format(r.at)} · {r.email} · <Link className="underline underline-offset-4" to={`/admin/pesanan?order=${r.orderNumber}`}>{r.orderNumber}</Link></p>
    {r.reply && reply === null && <div className="rounded-lg bg-muted p-3 text-sm"><p className="text-xs font-medium">Balasan Anda</p><p className="whitespace-pre-line [overflow-wrap:anywhere]">{r.reply}</p></div>}
    {reply === null
      ? <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setReply(r.reply)}><MessageSquareReply />{r.reply ? 'Ubah balasan' : 'Balas'}</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void change({ hidden: !r.hidden }, r.hidden ? 'Ulasan ditampilkan.' : 'Ulasan disembunyikan.')}>{r.hidden ? <><Eye />Tampilkan</> : <><EyeOff />Sembunyikan</>}</Button>
      </div>
      : <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void change({ reply }, reply.trim() ? 'Balasan disimpan.' : 'Balasan dihapus.') }}>
        <Textarea autoFocus aria-label="Balasan" placeholder="Tampil di bawah ulasan ini untuk semua pengunjung." maxLength={REVIEW_LIMITS.reply} value={reply} onChange={(e) => setReply(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy || reply.trim() === r.reply}>{r.reply && !reply.trim() ? 'Hapus balasan' : 'Simpan balasan'}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setReply(null)}>Batal</Button>
        </div>
      </form>}
  </li>
}

export default function Ulasan() {
  const [params, setParams] = useSearchParams()
  const filter = readReviewFilter(params)
  const set = (changes: Record<string, string | number>) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (!('page' in changes)) next.delete('page')
    for (const [key, value] of Object.entries(changes)) { if (value === '' || value === 'all' || value === 1 && key === 'page') next.delete(key); else next.set(key, String(value)) }
    return next
  })
  const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v !== null).map(([k, v]) => [k, String(v)])).toString()
  const { data, error } = useQuery({ queryKey: ['kios-reviews', query], queryFn: () => request<ReviewList>(`${API}?${query}`), placeholderData: keepPreviousData })
  const pages = data ? Math.max(1, Math.ceil(data.total / REVIEW_LIMITS.adminPage)) : 1
  const filtered = filter.tab !== 'all' || filter.product !== null || filter.rating !== null
  return <div className="space-y-6">
    <PageHeader title="Ulasan" description="Hanya pembeli yang bisa menulis ulasan. Anda bisa menyembunyikan atau membalasnya." />
    <div className="flex flex-wrap gap-2">
      <select aria-label="Status" className={SELECT} value={filter.tab} onChange={(e) => set({ tab: e.target.value })}>
        {(Object.keys(REVIEW_TABS) as ReviewTab[]).map((t) => <option key={t} value={t}>{t === 'all' ? 'Semua status' : REVIEW_TABS[t]}</option>)}</select>
      <select aria-label="Produk" className={SELECT} value={filter.product ?? ''} onChange={(e) => set({ product: e.target.value })}>
        <option value="">Semua produk</option>{data?.products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select>
      <select aria-label="Bintang" className={SELECT} value={filter.rating ?? ''} onChange={(e) => set({ rating: e.target.value })}>
        <option value="">Semua bintang</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} bintang</option>)}</select>
    </div>
    {error ? <p className="text-sm text-destructive">{error.message}</p>
      : !data ? <p className="text-sm text-muted-foreground">Memuat...</p>
      : !data.items.length ? <EmptyState icon={Star} title={filtered ? 'Tidak ada ulasan yang cocok.' : 'Belum ada ulasan.'} description={filtered ? undefined : 'Pembeli menulis ulasan dari Area Pembeli setelah pesanannya lunas.'} />
      : <ul className="max-w-3xl space-y-3" aria-label="Ulasan">{data.items.map((r) => <Review key={r.id} review={r} />)}</ul>}
    {data && pages > 1 && <div className="flex max-w-3xl items-center justify-end gap-2 text-sm">
      <span className="text-muted-foreground">Halaman {filter.page} dari {pages}</span>
      <Button variant="outline" size="sm" disabled={filter.page <= 1} onClick={() => set({ page: filter.page - 1 })}>Sebelumnya</Button>
      <Button variant="outline" size="sm" disabled={filter.page >= pages} onClick={() => set({ page: filter.page + 1 })}>Berikutnya</Button>
    </div>}
  </div>
}

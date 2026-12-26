/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, GitMerge, Pin, PinOff, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { POST_LIMITS, STATUS_LABELS, type Board, type Comment, type PostDetail, type ProductSummary, type SimilarPost } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { date, request } from '@/ui/shared'
import { SOURCE_LABELS, StatusBadge } from './Posts'

const selectClass = 'h-9 rounded-md border bg-background px-2 text-sm'
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')

/** The post sheet beside the table: status, board, pin, merge, comments, and internal notes. */
export function PostSheet({ product, boards, id, ids, onClose, onOpen }: { product: ProductSummary; boards: Board[]; id: number | null; ids: number[]; onClose: () => void; onOpen: (id: number) => void }) {
  const post = useQuery<PostDetail>({ queryKey: [`/api/feedback/posts/${id}?productId=${product.id}`], enabled: id !== null })
  const [merging, setMerging] = useState(false)
  const [removing, setRemoving] = useState(false)
  const at = id === null ? -1 : ids.indexOf(id)
  const data = post.data

  const update = (change: object) => request(`/api/feedback/posts/${id}`, 'PUT', { productId: product.id, ...change }).catch(failed)

  return <>
    <DetailDrawer open={id !== null} onOpenChange={open => { if (!open) onClose() }} loading={post.isPending} error={post.error?.message} onRetry={() => void post.refetch()}
      title={data?.title ?? 'Masukan'} status={data && <StatusBadge status={data.status} />}
      subtitle={data && <>{data.board.name} · {SOURCE_LABELS[data.source]} · <span className="[overflow-wrap:anywhere]">{data.author?.name ?? 'Tanpa penulis'}</span> · {date.format(new Date(data.created_at))}</>}
      onPrevious={at > 0 ? () => onOpen(ids[at - 1]!) : undefined} onNext={at >= 0 && at < ids.length - 1 ? () => onOpen(ids[at + 1]!) : undefined}
      actions={data && <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Status" className={selectClass} value={data.status} onChange={event => void update({ status: event.target.value })}>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Papan" className={selectClass} value={data.board_id} onChange={event => void update({ boardId: Number(event.target.value) })}>
          {boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}
        </select>
        <Button variant="outline" size="sm" onClick={() => void update({ pinned: !data.pinned })}>{data.pinned ? <><PinOff />Lepas sematan</> : <><Pin />Sematkan</>}</Button>
        {data.merged_into === null
          ? <Button variant="outline" size="sm" onClick={() => setMerging(true)}><GitMerge />Gabungkan</Button>
          : <Button variant="outline" size="sm" onClick={() => request(`/api/feedback/posts/${data.id}/merge?productId=${product.id}`, 'DELETE').then(() => toast.success('Dipisahkan lagi.'), failed)}><Undo2 />Pisahkan</Button>}
        {data.board.is_public && data.merged_into === null && <Button variant="ghost" size="sm" asChild><a href={`/p/${product.slug}/masukan/${data.slug}`} target="_blank" rel="noreferrer"><ExternalLink />Portal</a></Button>}
        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRemoving(true)}><Trash2 />Hapus</Button>
      </div>}>
      {data && <div className="space-y-6 break-words p-4 sm:p-6">
        <div className="flex gap-6 text-sm">
          <span><b className="tabular-nums">{data.vote_count}</b> suara</span>
          <span><b className="tabular-nums">{data.comment_count}</b> komentar</span>
        </div>
        {data.merged_into_post && <p className="rounded-md border bg-muted/50 p-3 text-sm">Digabung ke <button type="button" className="font-medium underline" onClick={() => onOpen(data.merged_into_post!.id)}>{data.merged_into_post.title}</button>. Suaranya dihitung di sana.</p>}
        {data.body ? <p className="whitespace-pre-line">{data.body}</p> : <p className="text-sm text-muted-foreground">Tanpa detail.</p>}
        {data.merged.length > 0 && <section>
          <h3 className="text-sm font-semibold">Digabung dari</h3>
          <ul className="mt-2 space-y-1">{data.merged.map(item => <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
            <button type="button" className="truncate text-left hover:underline" onClick={() => onOpen(item.id)}>{item.title}</button>
            <Button variant="ghost" size="sm" onClick={() => request(`/api/feedback/posts/${item.id}/merge?productId=${product.id}`, 'DELETE').then(() => toast.success('Dipisahkan lagi.'), failed)}>Pisahkan</Button>
          </li>)}</ul>
        </section>}
        <Comments product={product} post={data} />
      </div>}
    </DetailDrawer>
    {data && <MergeDialog open={merging} onOpenChange={setMerging} product={product} post={data} onMerged={rootId => { setMerging(false); onOpen(rootId) }} />}
    <ConfirmDialog open={removing} onOpenChange={setRemoving} destructive confirmLabel="Hapus" title={`Hapus “${data?.title ?? ''}”?`}
      description="Suara dan komentarnya ikut terhapus. Masukan yang digabung ke sini kembali berdiri sendiri."
      onConfirm={() => request(`/api/feedback/posts/${id}?productId=${product.id}`, 'DELETE').then(() => { toast.success('Masukan dihapus.'); onClose() })} />
  </>
}

function Comments({ product, post }: { product: ProductSummary; post: PostDetail }) {
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const [replyTo, setReplyTo] = useState<Comment | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request(`/api/feedback/posts/${post.id}/comments`, 'POST', { productId: product.id, body, internal, parentId: replyTo?.id ?? null })
      setBody(''); setReplyTo(null)
    } catch (error) { failed(error) } finally { setBusy(false) }
  }
  const remove = (comment: Comment) => request(`/api/feedback/comments/${comment.id}?productId=${product.id}`, 'DELETE').catch(failed)
  const top = post.comments.filter(comment => comment.parent_id === null)
  const view = (comment: Comment) => <div className={`rounded-md p-3 ${comment.internal ? 'border border-amber-300 bg-amber-50 dark:bg-amber-950/30' : 'border'}`}>
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <b className="min-w-0">{comment.author.name}</b>
      {comment.author.kind === 'staff' && !comment.internal && <span className="rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground">Tim</span>}
      {comment.internal && <span className="rounded-full bg-amber-200 px-2 text-xs font-semibold text-amber-900">Catatan internal</span>}
      {comment.post_id !== post.id && <span className="text-xs text-muted-foreground">dari masukan yang digabung</span>}
      <span className="text-muted-foreground">{date.format(new Date(comment.created_at))}</span>
    </div>
    <p className="mt-1 whitespace-pre-line text-sm">{comment.deleted ? <i className="text-muted-foreground">Komentar dihapus.</i> : comment.body}</p>
    {!comment.deleted && <div className="mt-1 flex gap-1">
      {comment.parent_id === null && !comment.internal && <Button variant="ghost" size="sm" onClick={() => setReplyTo(comment)}>Balas</Button>}
      <Button variant="ghost" size="sm" onClick={() => void remove(comment)}>Hapus</Button>
    </div>}
  </div>
  return <section aria-labelledby="fb-sheet-comments" className="space-y-3">
    <h3 id="fb-sheet-comments" className="text-sm font-semibold">Komentar dan catatan</h3>
    {top.length === 0 && <p className="text-sm text-muted-foreground">Belum ada komentar.</p>}
    {top.map(comment => <div key={comment.id} className="space-y-2">
      {view(comment)}
      {post.comments.filter(reply => reply.parent_id === comment.id).map(reply => <div key={reply.id} className="ml-6">{view(reply)}</div>)}
    </div>)}
    <form onSubmit={submit} className="space-y-2 border-t pt-4">
      <Label htmlFor="fb-staff-comment">{replyTo ? `Balas ${replyTo.author.name}` : internal ? 'Catatan internal (hanya tim)' : 'Komentar sebagai tim'}</Label>
      <Textarea id="fb-staff-comment" value={body} onChange={event => setBody(event.target.value)} maxLength={POST_LIMITS.comment} required rows={3} disabled={busy} />
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={internal} onCheckedChange={value => setInternal(value === true)} />Catatan internal</label>
        {replyTo && <Button variant="ghost" size="sm" onClick={() => setReplyTo(null)}>Batal balas</Button>}
        <Button type="submit" size="sm" disabled={busy} className="ml-auto">{internal ? 'Simpan catatan' : 'Kirim'}</Button>
      </div>
    </form>
  </section>
}

/** "Gabungkan": find the post this one duplicates; its votes and comments count there. */
function MergeDialog({ open, onOpenChange, product, post, onMerged }: { open: boolean; onOpenChange: (open: boolean) => void; product: ProductSummary; post: PostDetail; onMerged: (rootId: number) => void }) {
  const [q, setQ] = useState(post.title)
  const [results, setResults] = useState<SimilarPost[]>([])
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      request<SimilarPost[]>(`/api/feedback/posts/similar?productId=${product.id}&q=${encodeURIComponent(q)}`).then(list => setResults(list.filter(item => item.id !== post.id)), () => setResults([]))
    }, 250)
    return () => clearTimeout(timer)
  }, [open, q, product.id, post.id])
  async function merge(target: SimilarPost) {
    try {
      const root = await request<PostDetail>(`/api/feedback/posts/${post.id}/merge`, 'POST', { productId: product.id, targetId: target.id })
      toast.success(`Digabung ke “${root.title}”.`)
      onMerged(root.id)
    } catch (error) { failed(error) }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Gabungkan “{post.title}”</DialogTitle>
        <DialogDescription>Pilih masukan yang sama. Suara dan komentar tetap tersimpan di sini dan dihitung di sana; bisa dipisahkan lagi.</DialogDescription>
      </DialogHeader>
      <Input aria-label="Cari masukan tujuan" value={q} onChange={event => setQ(event.target.value)} placeholder="Cari judul…" autoFocus />
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {results.map(item => <li key={item.id}>
          <button type="button" onClick={() => void merge(item)} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted">
            <span className="font-medium">{item.title}</span><span className="shrink-0 text-muted-foreground">{item.vote_count} suara · {STATUS_LABELS[item.status]}</span>
          </button>
        </li>)}
        {results.length === 0 && <li className="px-2 py-4 text-sm text-muted-foreground">Tidak ada masukan yang mirip. Coba kata lain.</li>}
      </ul>
    </DialogContent>
  </Dialog>
}

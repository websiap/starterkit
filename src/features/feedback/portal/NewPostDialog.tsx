/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { POST_LIMITS, STATUS_LABELS, type PostDetail, type SimilarPost } from '../contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import type { PortalData } from './Document'
import { portalPath } from './format'
import { VisitorError, visitorApi } from './visitor-api'

/** "Kirim masukan": board, title (similar posts show while typing), details. Opens the new post's page when sent. */
export function NewPostDialog({ open, onOpenChange, data, onError }: { open: boolean; onOpenChange: (open: boolean) => void; data: PortalData; onError: (error: unknown) => void }) {
  const boards = data.boards.filter(board => board.accepts_posts)
  const [boardId, setBoardId] = useState(() => boards.find(board => board.id === data.boardId)?.id ?? boards[0]?.id ?? 0)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [similar, setSimilar] = useState<SimilarPost[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const slug = data.product.slug

  useEffect(() => {
    const q = title.trim()
    if (q.length < 3) { setSimilar([]); return }
    const timer = setTimeout(() => {
      visitorApi<SimilarPost[]>(slug, `/posts/similar?q=${encodeURIComponent(q)}`).then(setSimilar, () => setSimilar([]))
    }, 300)
    return () => clearTimeout(timer)
  }, [slug, title])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      const post = await visitorApi<PostDetail>(slug, '/posts', 'POST', { boardId, title, body })
      location.href = portalPath(slug, `/masukan/${post.slug}`)
    } catch (error) {
      if (error instanceof VisitorError && error.errors) setErrors(error.errors)
      else onError(error)
      setBusy(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Kirim masukan untuk {data.product.name}</DialogTitle>
        <DialogDescription>Satu masukan untuk satu kebutuhan. Kamu otomatis mendukungnya.</DialogDescription>
      </DialogHeader>
      {boards.length === 0
        ? <p className="text-sm text-muted-foreground">Saat ini belum ada papan yang menerima masukan baru.</p>
        : <form id="fb-new-post-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="fb-np-board">Papan</Label>
            <select id="fb-np-board" value={boardId} onChange={event => setBoardId(Number(event.target.value))}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm">
              {boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fb-np-title">Judul</Label>
            <Input id="fb-np-title" value={title} onChange={event => setTitle(event.target.value)} required minLength={POST_LIMITS.titleMin} maxLength={POST_LIMITS.title}
              placeholder="Tulis singkat yang kamu perlukan" aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'fb-np-title-error' : undefined} autoFocus />
            {errors.title && <p id="fb-np-title-error" className="text-sm text-destructive">{errors.title}</p>}
          </div>
          {similar.length > 0 && <section aria-label="Masukan serupa" className="rounded-lg border bg-muted/50 p-3">
            <p className="text-sm font-medium">Mungkin sudah ada: dukung saja</p>
            <ul className="mt-2 space-y-1">
              {similar.map(post => <li key={post.id}>
                <a href={portalPath(slug, `/masukan/${post.slug}`)} className="flex items-baseline justify-between gap-3 rounded px-1 py-1 text-sm hover:bg-background">
                  <span className="font-medium">{post.title}</span>
                  <span className="shrink-0 text-muted-foreground">{post.vote_count} suara · {STATUS_LABELS[post.status]}</span>
                </a>
              </li>)}
            </ul>
          </section>}
          <div className="space-y-2">
            <Label htmlFor="fb-np-body">Detail</Label>
            <Textarea id="fb-np-body" value={body} onChange={event => setBody(event.target.value)} maxLength={POST_LIMITS.body} rows={5}
              placeholder="Apa yang kamu perlukan, dan kenapa?" aria-invalid={Boolean(errors.body)} />
            {errors.body && <p className="text-sm text-destructive">{errors.body}</p>}
          </div>
          {errors.boardId && <p className="text-sm text-destructive">{errors.boardId}</p>}
        </form>}
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>Batal</Button>
        {boards.length > 0 && <Button type="submit" form="fb-new-post-form" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim'}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

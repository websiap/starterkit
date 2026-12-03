/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { POST_LIMITS, type Board, type PostDetail, type ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { RequestError, request } from '@/ui/shared'

/** A post written by the team (from a call or a chat elsewhere): it starts with no votes. */
export function NewStaffPost({ open, onOpenChange, product, boards, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; product: ProductSummary; boards: Board[]; onCreated: (id: number) => void }) {
  const [form, setForm] = useState({ boardId: 0, title: '', body: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setForm({ boardId: boards[0]?.id ?? 0, title: '', body: '' }); setErrors({}) } }, [open, boards])
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const post = await request<PostDetail>('/api/feedback/posts', 'POST', { productId: product.id, ...form })
      toast.success('Masukan dibuat.')
      onOpenChange(false)
      onCreated(post.id)
    } catch (error) {
      if (error instanceof RequestError && (error.data as { errors?: Record<string, string> })?.errors) setErrors((error.data as { errors: Record<string, string> }).errors)
      else toast.error(error instanceof Error ? error.message : 'Gagal membuat masukan.')
    } finally { setBusy(false) }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader><DialogTitle>Masukan baru</DialogTitle><DialogDescription>Dicatat atas nama tim, tanpa suara awal.</DialogDescription></DialogHeader>
      <form id="fb-staff-post" onSubmit={submit} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="fb-sp-board">Papan</Label>
          <select id="fb-sp-board" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={form.boardId} onChange={event => setForm({ ...form, boardId: Number(event.target.value) })}>
            {boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}
          </select></div>
        <div className="space-y-2"><Label htmlFor="fb-sp-title">Judul</Label>
          <Input id="fb-sp-title" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} required minLength={POST_LIMITS.titleMin} maxLength={POST_LIMITS.title} aria-invalid={Boolean(errors.title)} />
          {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}</div>
        <div className="space-y-2"><Label htmlFor="fb-sp-body">Detail</Label>
          <Textarea id="fb-sp-body" value={form.body} onChange={event => setForm({ ...form, body: event.target.value })} maxLength={POST_LIMITS.body} rows={5} /></div>
      </form>
      <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Batal</Button><Button type="submit" form="fb-staff-post" disabled={busy}>Buat</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

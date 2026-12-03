/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LIMITS, type Board, type ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { request } from '@/ui/shared'

const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')

/** Admins: a product's boards. Rename, public or private, taking posts, order, and delete (only when empty). */
export function BoardManager({ open, onOpenChange, product, boards }: { open: boolean; onOpenChange: (open: boolean) => void; product: ProductSummary; boards: Board[] }) {
  const [name, setName] = useState('')
  const save = (board: Board, change: Partial<{ name: string; isPublic: boolean; acceptsPosts: boolean }>) =>
    request(`/api/admin/feedback/boards/${board.id}`, 'PUT', { productId: product.id, name: board.name, description: board.description, isPublic: board.is_public, acceptsPosts: board.accepts_posts, ...change }).catch(failed)
  const move = (index: number, by: number) => {
    const ids = boards.map(board => board.id)
    ;[ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!]
    return request('/api/admin/feedback/boards', 'PUT', { productId: product.id, ids }).catch(failed)
  }
  async function add(event: FormEvent) {
    event.preventDefault()
    try { await request('/api/admin/feedback/boards', 'POST', { productId: product.id, name }); setName('') } catch (error) { failed(error) }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader><DialogTitle>Papan {product.name}</DialogTitle>
        <DialogDescription>Papan privat hanya terlihat oleh tim. Papan yang masih berisi masukan tidak bisa dihapus: pindahkan masukannya dulu.</DialogDescription></DialogHeader>
      <ul className="divide-y rounded-lg border">
        {boards.map((board, index) => <li key={board.id} className="flex flex-wrap items-center gap-3 p-3">
          <Input aria-label={`Nama papan ${board.name}`} defaultValue={board.name} maxLength={LIMITS.boardName} className="h-8 max-w-56"
            onBlur={event => { const value = event.target.value.trim(); if (value && value !== board.name) void save(board, { name: value }) }} />
          <span className="text-sm text-muted-foreground">{board.post_count} masukan</span>
          <label className="flex items-center gap-2 text-sm"><Switch checked={board.is_public} onCheckedChange={value => void save(board, { isPublic: value })} />Publik</label>
          <label className="flex items-center gap-2 text-sm"><Switch checked={board.accepts_posts} onCheckedChange={value => void save(board, { acceptsPosts: value })} />Terima masukan</label>
          <span className="ml-auto flex gap-1">
            <Button variant="ghost" size="icon" aria-label={`Naikkan ${board.name}`} disabled={index === 0} onClick={() => void move(index, -1)}><ArrowUp /></Button>
            <Button variant="ghost" size="icon" aria-label={`Turunkan ${board.name}`} disabled={index === boards.length - 1} onClick={() => void move(index, 1)}><ArrowDown /></Button>
            <Button variant="ghost" size="icon" aria-label={`Hapus ${board.name}`} disabled={board.post_count > 0}
              onClick={() => request(`/api/admin/feedback/boards/${board.id}?productId=${product.id}`, 'DELETE').catch(failed)}><Trash2 /></Button>
          </span>
        </li>)}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input aria-label="Nama papan baru" placeholder="Papan baru" value={name} onChange={event => setName(event.target.value)} maxLength={LIMITS.boardName} required />
        <Button type="submit">Tambah</Button>
      </form>
    </DialogContent>
  </Dialog>
}

/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Copy, EyeOff, FolderPlus, Package, Pencil, Plus, Ticket, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { TicketCategory, TicketType } from '../../contract'
import { EventWorkspace, attempt, useEvent } from '../EventWorkspace'
import { errorMessage, useCanManage } from '../format'
import { priceLabel, stockLabel, ticketStatus } from './status'
import { TicketSheet } from './TicketSheet'

/** `/app/acara/:id/tiket` (SPEC: "Tiket & produk"). */
export default function TicketsPage() {
  return <EventWorkspace><Tickets /></EventWorkspace>
}

type Removing = { kind: 'ticket'; item: TicketType } | { kind: 'category'; item: TicketCategory }
type Editing = { ticket: TicketType | null; categoryId: number; key: number }

function Tickets() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data: categories, error } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const [editing, setEditing] = useState<Editing | null>(null)
  const [category, setCategory] = useState<TicketCategory | 'new' | null>(null)
  const [removing, setRemoving] = useState<Removing | null>(null)
  const base = `/api/admin/acara/${event.id}`
  const open = (ticket: TicketType | null, categoryId: number) => setEditing({ ticket, categoryId, key: Date.now() })

  const move = (ids: number[], index: number, by: -1 | 1, path: string) => {
    const next = [...ids]
    ;[next[index], next[index + by]] = [next[index + by]!, next[index]!]
    void attempt(() => request(`${base}/${path}/urutan`, 'POST', { ids: next }), 'Urutan diperbarui.')
  }

  const total = categories?.reduce((sum, c) => sum + c.tickets.length, 0) ?? 0

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Tiket & produk</h2><p className="text-sm text-muted-foreground">Buat dan atur tiket serta produk yang dijual, dikelompokkan per kategori.</p></div>
      {canManage && categories && <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setCategory('new')}><FolderPlus />Buat kategori</Button>
        <Button onClick={() => open(null, categories[0]!.id)}><Plus />Buat tiket</Button>
      </div>}
    </div>

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!categories && !error && <Skeleton className="h-48 w-full rounded-xl" />}
    {categories && total === 0 && categories.length === 1 && <EmptyState icon={Ticket} title="Belum ada tiket"
      description="Tambahkan setidaknya satu tiket: gratis, berbayar, donasi, atau bertingkat. Produk seperti kaos atau parkir juga bisa."
      action={canManage && <Button onClick={() => open(null, categories[0]!.id)}><Plus />Buat tiket</Button>} />}

    {categories && (total > 0 || categories.length > 1) && categories.map((cat, catIndex) => <section key={cat.id} className="rounded-xl border bg-card" aria-labelledby={`category-${cat.id}`}>
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><h3 id={`category-${cat.id}`} className="font-semibold">{cat.name}</h3>{cat.hidden && <Badge variant="outline"><EyeOff />Tersembunyi</Badge>}</div>
          {cat.description && <p className="text-sm text-muted-foreground">{cat.description}</p>}
        </div>
        {canManage && <RowActions label={`Aksi untuk kategori ${cat.name}`} actions={[
          { label: 'Tambah tiket di sini', icon: Plus, onSelect: () => open(null, cat.id) },
          { label: 'Ubah kategori', icon: Pencil, onSelect: () => setCategory(cat) },
          { label: 'Pindah ke atas', icon: ArrowUp, hidden: catIndex === 0, onSelect: () => move(categories.map((c) => c.id), catIndex, -1, 'kategori') },
          { label: 'Pindah ke bawah', icon: ArrowDown, hidden: catIndex === categories.length - 1, onSelect: () => move(categories.map((c) => c.id), catIndex, 1, 'kategori') },
        ]} danger={[{ label: 'Hapus kategori', icon: Trash2, hidden: categories.length === 1, onSelect: () => setRemoving({ kind: 'category', item: cat }) }]} />}
      </header>
      {cat.tickets.length === 0
        ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">Kategori ini belum punya tiket.</p>
        : <ul className="divide-y">{cat.tickets.map((ticket, index) => {
          const status = ticketStatus(ticket)
          const Icon = ticket.kind === 'product' ? Package : Ticket
          return <li key={ticket.id} className={cn('relative flex items-center gap-4 px-4 py-3', ticket.highlighted && 'bg-primary/5')}>
            <Icon className="size-5 shrink-0 text-muted-foreground" aria-label={ticket.kind === 'product' ? 'Produk' : 'Tiket'} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <button type="button" className="text-left font-medium after:absolute after:inset-0 hover:underline" onClick={() => open(ticket, cat.id)}>{ticket.name}</button>
              <p className="text-sm text-muted-foreground">{priceLabel(ticket)} · {stockLabel(ticket)}</p>
            </div>
            <Badge variant={status.tone} title={status.hint}>{status.label}</Badge>
            {canManage && <div className="relative z-10"><RowActions label={`Aksi untuk ${ticket.name}`} actions={[
              { label: 'Ubah', icon: Pencil, onSelect: () => open(ticket, cat.id) },
              { label: 'Duplikat', icon: Copy, onSelect: () => void attempt(() => request(`${base}/tiket/${ticket.id}/duplikat`, 'POST'), 'Tiket diduplikat.') },
              { label: 'Pindah ke atas', icon: ArrowUp, hidden: index === 0, onSelect: () => move(cat.tickets.map((t) => t.id), index, -1, 'tiket') },
              { label: 'Pindah ke bawah', icon: ArrowDown, hidden: index === cat.tickets.length - 1, onSelect: () => move(cat.tickets.map((t) => t.id), index, 1, 'tiket') },
            ]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving({ kind: 'ticket', item: ticket }) }]} /></div>}
          </li>
        })}</ul>}
    </section>)}

    {editing && categories && <TicketSheet key={editing.key} event={event} categories={categories} ticket={editing.ticket} categoryId={editing.categoryId}
      open onOpenChange={(next) => { if (!next) setEditing(null) }} />}
    {category && <CategoryDialog key={category === 'new' ? 'new' : category.id} eventId={event.id} category={category === 'new' ? null : category} onClose={() => setCategory(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={removing?.kind === 'category' ? `Hapus kategori “${removing.item.name}”?` : `Hapus “${removing?.item.name ?? ''}”?`}
      description={removing?.kind === 'category' ? 'Semua tiket di dalamnya ikut terhapus. Tindakan ini tidak bisa dibatalkan.' : 'Tiket yang sudah terjual tidak bisa dihapus; sembunyikan saja.'}
      onConfirm={async () => {
        if (!removing) return
        await request(removing.kind === 'category' ? `${base}/kategori/${removing.item.id}` : `${base}/tiket/${removing.item.id}`, 'DELETE')
        toast.success(removing.kind === 'category' ? 'Kategori dihapus.' : 'Tiket dihapus.')
      }} />
  </div>
}

function CategoryDialog({ eventId, category, onClose }: { eventId: number; category: TicketCategory | null; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const [description, setDescription] = useState(category?.description ?? '')
  const [hidden, setHidden] = useState(category?.hidden ?? false)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await request(category ? `/api/admin/acara/${eventId}/kategori/${category.id}` : `/api/admin/acara/${eventId}/kategori`, category ? 'PUT' : 'POST', { name, description, hidden })
      toast.success(category ? 'Kategori disimpan.' : 'Kategori dibuat.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{category ? 'Ubah kategori' : 'Kategori baru'}</DialogTitle>
          <DialogDescription>Kategori mengelompokkan tiket di halaman acara, misalnya “Tiket” dan “Merchandise”.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2"><Label htmlFor="category-name">Nama</Label><Input id="category-name" required autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="category-description">Deskripsi</Label><Textarea id="category-description" rows={2} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={hidden} onCheckedChange={(v) => setHidden(v === true)} />Sembunyikan kategori dari halaman acara</label>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

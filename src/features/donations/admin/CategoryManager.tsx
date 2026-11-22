/** @jsxImportSource react */
// "Kelola kategori" (INVENTORY 2.8): add, rename (the URL slug follows the name), make private, order, and delete —
// a category still in use is deleted only after its campaigns move to another one.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { Category } from '@/features/donations/contract'
import { slugify } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { request } from '@/ui/shared'
import { FormDialog } from '@/features/auth/admin/UserDialogs'

type OnClose = () => void

/** The sheet over the campaign list. Every change returns the whole category list, which the page refetches. */
export function CategoryManager({ categories, onClose }: { categories: Category[]; onClose: OnClose }) {
  const client = useQueryClient()
  const [renaming, setRenaming] = useState<Category | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(promise: Promise<{ categories: Category[] }>, done: string) {
    setBusy(true)
    try {
      const { categories: next } = await promise
      client.setQueryData(['/api/admin/kategori'], { categories: next })
      toast.success(done)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    setBusy(false)
  }
  const update = (id: number, patch: Record<string, unknown>, done: string) => run(request(`/api/admin/kategori/${id}`, 'PUT', patch), done)
  const remove = (id: number, moveTo: number | null) => run(request(`/api/admin/kategori/${id}?moveTo=${moveTo ?? ''}`, 'DELETE'), 'Kategori dihapus.')

  return <>
    <Sheet open onOpenChange={open => { if (!open) onClose() }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 sm:max-w-lg">
        <SheetHeader className="pr-10">
          <SheetTitle>Kelola kategori</SheetTitle>
          <SheetDescription>Urutan di sini sama dengan urutan tab kategori di halaman depan.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          <div className="divide-y rounded-lg border">
            {categories.map(category => <div key={category.id} className="flex items-start gap-2 p-3">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-1.5 font-medium">
                  {category.name}
                  {category.private && <Badge variant="outline">Privat</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {category.campaigns} kampanye · /?kategori={category.slug}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${category.name}`} disabled={busy || category.position === 0}
                  onClick={() => void update(category.id, { move: 'up' }, 'Urutan kategori diubah.')}><ArrowUp /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${category.name}`} disabled={busy || category.position === categories.length - 1}
                  onClick={() => void update(category.id, { move: 'down' }, 'Urutan kategori diubah.')}><ArrowDown /></Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${category.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setRenaming(category)}>Ganti nama…</DropdownMenuItem>
                    <DropdownMenuItem disabled={busy}
                      onSelect={() => void update(category.id, { private: !category.private }, category.private ? 'Kategori dipublikasikan.' : 'Kategori dibuat privat.')}>
                      {category.private ? 'Jadikan publik' : 'Jadikan privat'}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(category)}>Hapus…</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>)}
          </div>
          <NewCategory onAdd={name => run(request('/api/admin/kategori', 'POST', { name }), `Kategori ${name} ditambah.`)} />
          <p className="text-xs text-muted-foreground">
            Kategori privat: kampanyenya tidak muncul di daftar publik dan embed, tetapi tetap bisa dibuka lewat tautan langsung.
            Tab kategori di halaman depan hanya menampilkan kategori publik yang punya kampanye terbit.
          </p>
        </div>
        <div className="flex justify-end border-t p-4"><Button onClick={onClose}>Selesai</Button></div>
      </SheetContent>
    </Sheet>

    {renaming && <FormDialog title="Ganti nama kategori" description={`Alamat filternya menjadi /?kategori=${slugify(renaming.name)}.`}
      submit="Simpan" busyLabel="Menyimpan…" onClose={() => setRenaming(null)}
      onSubmit={async data => { await update(renaming.id, { name: String(data.get('name') ?? '') }, 'Nama kategori diganti.'); setRenaming(null) }}>
      <div className="space-y-2"><Label htmlFor="category-name">Nama</Label>
        <Input id="category-name" name="name" defaultValue={renaming.name} required maxLength={60} autoFocus /></div>
    </FormDialog>}

    {deleting && <DeleteCategory category={deleting} categories={categories} busy={busy}
      onClose={() => setDeleting(null)} onDelete={remove} />}
  </>
}

function NewCategory({ onAdd }: { onAdd: (name: string) => void }) {
  const [name, setName] = useState('')
  return <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (name.trim()) { onAdd(name.trim()); setName('') } }}>
    <Label htmlFor="category-new">Kategori baru</Label>
    <div className="flex gap-2">
      <Input id="category-new" value={name} onChange={event => setName(event.target.value)} maxLength={60} placeholder="Misal: Kesehatan" autoComplete="off" />
      <Button type="submit" variant="outline" disabled={!name.trim()}><Plus />Tambah</Button>
    </div>
  </form>
}

function DeleteCategory({ category, categories, busy, onClose, onDelete }: {
  category: Category; categories: Category[]; busy: boolean; onClose: OnClose; onDelete: (id: number, moveTo: number | null) => void
}) {
  const others = categories.filter(entry => entry.id !== category.id)
  const [moveTo, setMoveTo] = useState<string>(others[0] ? String(others[0].id) : '')
  return <FormDialog title={`Hapus kategori ${category.name}?`}
    description={category.campaigns
      ? `${category.campaigns} kampanye masih memakai kategori ini. Pindahkan dulu ke kategori lain; riwayat donasinya tidak berubah.`
      : 'Kategori ini tidak dipakai kampanye mana pun.'}
    submit={category.campaigns ? `Pindahkan ${category.campaigns} kampanye & hapus` : 'Hapus kategori'} busyLabel="Menghapus…" destructive
    canSubmit={category.campaigns === 0 || Boolean(moveTo)} onClose={onClose}
    onSubmit={async () => { onDelete(category.id, category.campaigns ? Number(moveTo) : null); onClose() }}>
    {category.campaigns > 0 && <div className="space-y-2">
      <Label htmlFor="category-move">Pindahkan kampanyenya ke</Label>
      <Select value={moveTo} onValueChange={setMoveTo}>
        <SelectTrigger id="category-move" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{others.map(entry => <SelectItem key={entry.id} value={String(entry.id)}>{entry.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
  </FormDialog>
}

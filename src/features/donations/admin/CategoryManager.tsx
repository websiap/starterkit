/** @jsxImportSource react */
// "Kelola kategori" (INVENTORY 2.8), as in the prototype: rows with reorder arrows, an inline rename with the
// filter-address preview, an inline Privat checkbox, and a delete that moves a category's campaigns first. A
// category still in use is deleted only after its campaigns move to another one; the last one cannot go.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Category } from '@/features/donations/contract'
import { slugify } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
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
  const [editing, setEditing] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const [busy, setBusy] = useState(false)
  const [addError, setAddError] = useState('')

  function apply(next: Category[]) { client.setQueryData(['/api/admin/kategori'], { categories: next }) }

  async function run(promise: Promise<{ categories: Category[] }>, done: string | ((next: Category[]) => string)) {
    setBusy(true)
    try {
      const { categories: next } = await promise
      apply(next)
      toast.success(typeof done === 'function' ? done(next) : done)
      return next
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
      return null
    }
    finally { setBusy(false) }
  }
  const update = (id: number, patch: Record<string, unknown>) => request<{ categories: Category[] }>(`/api/admin/kategori/${id}`, 'PUT', patch)
  const remove = (id: number, moveTo: number | null) => request<{ categories: Category[] }>(`/api/admin/kategori/${id}?moveTo=${moveTo ?? ''}`, 'DELETE')

  /** Renames inline; the toast mirrors the prototype's, naming the address the server actually kept. */
  async function rename(category: Category, name: string) {
    const trimmed = name.trim()
    if (!trimmed) { toast.error('Isi nama kategori.'); return }
    const next = await run(update(category.id, { name: trimmed }),
      list => {
        const saved = list.find(entry => entry.id === category.id)
        return saved && saved.slug !== category.slug
          ? `Nama diganti. Alamat filternya sekarang /?kategori=${saved.slug}.`
          : 'Nama diganti.'
      })
    if (next) setEditing(null)
  }

  async function togglePrivate(category: Category, isPrivate: boolean) {
    await run(update(category.id, { private: isPrivate }),
      isPrivate
        ? `${category.name} privat: ${category.campaigns} kampanye disembunyikan dari daftar publik.`
        : `${category.name} publik lagi. Kampanye yang \u201cTampil di daftar\u201d muncul kembali.`)
  }

  async function add(input: HTMLInputElement) {
    const trimmed = input.value.trim()
    if (!trimmed) { setAddError('Isi nama kategori.'); return }
    setBusy(true)
    try {
      const { categories: next } = await request<{ categories: Category[] }>('/api/admin/kategori', 'POST', { name: trimmed })
      apply(next)
      input.value = ''
      setAddError('')
      toast.success(`Kategori ${trimmed} ditambahkan di urutan terakhir.`)
    } catch (error) {
      setAddError(error instanceof Error ? error.message : 'Gagal menambahkan.')
    }
    setBusy(false)
  }

  return <>
    <Sheet open onOpenChange={open => { if (!open) onClose() }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 sm:max-w-lg">
        <SheetHeader className="pr-10">
          <SheetTitle>Kelola kategori</SheetTitle>
          <SheetDescription>Urutan di sini sama dengan urutan tab kategori di halaman depan.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          <div className="divide-y rounded-lg border">
            {categories.map((category, index) => <div key={category.id} className="flex flex-wrap items-center gap-2 p-3">
              <div className="flex flex-col">
                <Button variant="ghost" size="icon" className="size-6" aria-label="Naikkan" disabled={busy || category.position === 0}
                  onClick={() => void run(update(category.id, { move: 'up' }), 'Urutan kategori diubah.')}><ChevronUp /></Button>
                <Button variant="ghost" size="icon" className="size-6" aria-label="Turunkan" disabled={busy || category.position === categories.length - 1}
                  onClick={() => void run(update(category.id, { move: 'down' }), 'Urutan kategori diubah.')}><ChevronDown /></Button>
              </div>
              <div className="min-w-0 flex-1">
                {editing === category.id
                  ? <RenameRow category={category} busy={busy} onCancel={() => setEditing(null)} onSave={name => void rename(category, name)} />
                  : <div className="min-w-0 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      {category.name}
                      {category.private && <Badge variant="outline">Privat</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">{category.campaigns} kampanye · /?kategori={category.slug}</p>
                  </div>}
              </div>
              <label className="flex items-center gap-1.5 text-xs">
                <Checkbox className="size-4" checked={category.private} disabled={busy}
                  onCheckedChange={value => void togglePrivate(category, value === true)} />
                Privat
              </label>
              {editing === category.id
                ? null
                : <Button variant="ghost" size="icon" className="size-8" aria-label={`Ganti nama ${category.name}`} onClick={() => setEditing(category.id)}><Pencil /></Button>}
              <Button variant="ghost" size="icon" className="size-8" aria-label={`Hapus ${category.name}`} onClick={() => setDeleting(category)}><Trash2 /></Button>
            </div>)}
          </div>
          <form className="space-y-2" onSubmit={event => { event.preventDefault(); const input = event.currentTarget.elements.namedItem('name') as HTMLInputElement; void add(input) }}>
            <Label htmlFor="category-new">Kategori baru</Label>
            <div className="flex gap-2">
              <Input id="category-new" name="name" maxLength={60} placeholder="Misal: Kesehatan" autoComplete="off" />
              <Button type="submit" variant="outline" disabled={busy}><Plus />Tambah</Button>
            </div>
            {addError && <p className="text-xs text-destructive" role="alert">{addError}</p>}
          </form>
          <p className="text-xs text-muted-foreground">
            Kategori privat: kampanyenya tidak muncul di daftar publik dan embed, tetapi tetap bisa dibuka lewat tautan langsung.
            Tab kategori di halaman depan hanya menampilkan kategori publik yang punya kampanye terbit.
          </p>
        </div>
        <div className="flex justify-end border-t p-4"><Button onClick={onClose}>Selesai</Button></div>
      </SheetContent>
    </Sheet>

    {deleting && <DeleteCategory category={deleting} categories={categories} busy={busy}
      onClose={() => setDeleting(null)} onDelete={(id, moveTo) => { void run(remove(id, moveTo), 'Kategori dihapus.') }} />}
  </>
}

/** The inline rename row: the name input with its filter-address preview and the save. */
function RenameRow({ category, busy, onCancel, onSave }: {
  category: Category; busy: boolean; onCancel: OnClose; onSave: (name: string) => void
}) {
  const [name, setName] = useState(category.name)
  return <form className="min-w-0 space-y-1" onSubmit={event => { event.preventDefault(); onSave(name) }}>
    <Input aria-label="Nama kategori" value={name} onChange={event => setName(event.target.value)} maxLength={60} autoFocus className="h-8" />
    <p className="text-xs text-muted-foreground">Alamat filter: /?kategori={slugify(name) || '—'}</p>
    <div className="flex gap-2 pt-1">
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Batal</Button>
      <Button type="submit" size="sm" disabled={busy || !name.trim()}>Simpan</Button>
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

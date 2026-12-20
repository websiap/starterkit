/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Category } from '@/features/shopkit/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/categories'
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

/** Produk > Kategori (`/admin/product/category/list`): add, rename, order, delete. */
export default function Categories() {
  const { data, error } = useQuery<Category[]>({ queryKey: [API] })
  const client = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null)
  const [removing, setRemoving] = useState<Category | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(work: () => Promise<unknown>, success: string, fallback: string) {
    setBusy(true)
    try { await work(); toast.success(success); return true } catch (failure) { toast.error(message(failure, fallback)); return false } finally { setBusy(false) }
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) { setNameError('Isi nama kategori (maks. 80 karakter).'); return }
    if (await run(() => request(API, 'POST', { name: name.trim() }), 'Kategori ditambahkan.', 'Gagal menambah kategori.')) {
      setName(''); setNameError(''); setAdding(false)
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault()
    if (editing && await run(() => request(`${API}/${editing.id}`, 'PUT', { name: editing.name }), 'Kategori diganti namanya.', 'Gagal menyimpan kategori.')) setEditing(null)
  }

  async function move(from: number, to: number) {
    const ids = data!.map((c) => c.id)
    const [id] = ids.splice(from, 1)
    ids.splice(to, 0, id!)
    try { client.setQueryData([API], await request<Category[]>(`${API}/order`, 'POST', { ids })) } catch (failure) { toast.error(message(failure, 'Gagal mengubah urutan.')) }
  }

  return <div className="space-y-6">
    <PageHeader title="Kategori" description="Kelompokkan produk agar pembeli mudah mencari. Urutan di sini dipakai di toko."
      actions={<Button onClick={() => { setName(''); setNameError(''); setAdding(true) }}><Plus />Tambah Kategori</Button>} />
    <SectionNav links={PRODUCT_LINKS} label="Menu produk" />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && <Card className="py-0"><CardContent className="px-0">
      {data.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Belum ada kategori.</p>}
      <ul className="divide-y">{data.map((category, i) => <li key={category.id} className="flex items-center gap-3 px-4 py-2.5">
        {editing?.id === category.id
          ? <form onSubmit={rename} className="flex flex-1 gap-2">
            <Input aria-label="Nama kategori" autoFocus maxLength={80} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} disabled={busy} />
            <Button type="submit" size="icon" aria-label="Simpan nama" disabled={busy}><Check /></Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Batal" onClick={() => setEditing(null)}><X /></Button>
          </form>
          : <>
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{category.name}</p><p className="text-xs text-muted-foreground">{category.products} produk · /kategori/{category.slug}</p></div>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${category.name}`} disabled={i === 0} onClick={() => void move(i, i - 1)}><ArrowUp /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${category.name}`} disabled={i === data.length - 1} onClick={() => void move(i, i + 1)}><ArrowDown /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Ganti nama ${category.name}`} onClick={() => setEditing({ id: category.id, name: category.name })}><Pencil /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus ${category.name}`} onClick={() => setRemoving(category)}><Trash2 /></Button>
          </>}
      </li>)}</ul>
    </CardContent></Card>}
    <Dialog open={adding} onOpenChange={(open) => { if (!open) setAdding(false) }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={add} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Tambah Kategori</DialogTitle>
            <DialogDescription>Kategori digunakan untuk mengelompokkan dan memfilter produk di toko.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="category-name">Nama kategori</Label>
            <Input id="category-name" autoFocus maxLength={80} placeholder="mis. Atasan Pria" value={name} aria-invalid={!!nameError || undefined}
              onChange={(e) => { setName(e.target.value); setNameError('') }} disabled={busy} />
            {nameError && <p className="text-sm text-destructive">{nameError}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAdding(false)}>Batal</Button>
            <Button type="submit" disabled={busy}>Simpan</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus kategori “${removing?.name ?? ''}”?`} description={removing?.products ? `${removing.products} produk di dalamnya tetap ada, tanpa kategori.` : 'Kategori ini belum berisi produk.'}
      onConfirm={async () => { if (removing) { await request(`${API}/${removing.id}`, 'DELETE'); toast.success('Kategori dihapus.') } }} />
  </div>
}

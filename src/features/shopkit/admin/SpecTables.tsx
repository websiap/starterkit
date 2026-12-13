/** @jsxImportSource react */
// Produk > Spesifikasi (`/admin/product/specs`): Spesifikasi Produk tables; a product picks one on its form.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { SPEC_LIMITS, type SpecRow, type SpecTable } from '@/features/shopkit/spec'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/specs'
export const useSpecTables = () => useQuery<SpecTable[]>({ queryKey: [API] })

type Draft = { name: string; rows: SpecRow[] }

export default function SpecTablesPage() {
  const { data: tables, error } = useSpecTables()
  const [editing, setEditing] = useState<{ id: number | null; draft: Draft } | null>(null)
  const [removing, setRemoving] = useState<SpecTable | null>(null)
  const queryClient = useQueryClient()

  return <div className="space-y-6">
    <PageHeader title="Spesifikasi Produk" description="Tabel spesifikasi yang tampil di halaman produk, misalnya bahan, ukuran, dan perawatan. Satu tabel bisa dipakai banyak produk."
      actions={<Button onClick={() => setEditing({ id: null, draft: { name: '', rows: [{ label: '', value: '' }] } })}><Plus />Tambah Spesifikasi</Button>} />
    <SectionNav links={PRODUCT_LINKS} label="Menu produk" />
    {error ? <EmptyState title="Spesifikasi tidak bisa dimuat" description={error.message} />
      : tables && !tables.length ? <EmptyState icon={ListChecks} title="Belum ada spesifikasi" description="Buat tabel, lalu pilih di form produk (bagian kanan, di bawah Kategori)." />
      : <div className="grid gap-4 md:grid-cols-2">{(tables ?? []).map((t) => <section key={t.id} className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex items-start justify-between gap-2">
          <div><h2 className="font-medium">{t.name}</h2><p className="text-xs text-muted-foreground">Dipakai {t.products} produk</p></div>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing({ id: t.id, draft: { name: t.name, rows: t.rows.map((r) => ({ ...r })) } })}><Pencil />Edit</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving(t)} aria-label={`Hapus ${t.name}`}><Trash2 /></Button>
          </div>
        </div>
        <dl className="divide-y rounded-lg border text-sm">{t.rows.map((r, i) => <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-2">
          <dt className="text-muted-foreground">{r.label}</dt><dd className="whitespace-pre-line">{r.value}</dd></div>)}</dl>
      </section>)}</div>}

    <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null) }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        {editing && <SpecForm id={editing.id} initial={editing.draft} onDone={() => { setEditing(null); void queryClient.invalidateQueries({ queryKey: [API] }) }} />}
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.name ?? ''}”?`} description={`Produk yang memakainya (${removing?.products ?? 0}) tidak lagi menampilkan spesifikasi.`}
      onConfirm={async () => {
        if (!removing) return
        await request(`${API}/${removing.id}`, 'DELETE')
        toast.success('Spesifikasi dihapus.')
      }} />
  </div>
}

function SpecForm({ id, initial, onDone }: { id: number | null; initial: Draft; onDone: () => void }) {
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const setRow = (i: number, patch: Partial<SpecRow>) => setDraft({ ...draft, rows: draft.rows.map((r, k) => (k === i ? { ...r, ...patch } : r)) })
  const move = (i: number, by: -1 | 1) => { const rows = [...draft.rows]; [rows[i], rows[i + by]] = [rows[i + by]!, rows[i]!]; setDraft({ ...draft, rows }) }

  async function save() {
    setBusy(true); setErrors({})
    try {
      await request(id === null ? API : `${API}/${id}`, id === null ? 'POST' : 'PUT', draft)
      toast.success(id === null ? 'Spesifikasi ditambahkan.' : 'Spesifikasi tersimpan.')
      onDone()
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> })?.errors : undefined
      if (fields) setErrors(fields)
      else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan spesifikasi.')
    } finally { setBusy(false) }
  }

  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
    <DialogHeader><DialogTitle>{id === null ? 'Tambah Spesifikasi' : 'Edit Spesifikasi'}</DialogTitle>
      <DialogDescription>Baris tampil berurutan di halaman produk. Baris yang kosong dilewati.</DialogDescription></DialogHeader>
    <div className="space-y-1.5">
      <Label htmlFor="spec-name">Nama</Label>
      <Input id="spec-name" autoFocus maxLength={SPEC_LIMITS.name} value={draft.name} placeholder="mis. Kaos Katun Combed" onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={!!errors.name || undefined} />
      <p className="text-xs text-muted-foreground">Hanya terlihat oleh staf, untuk memilih di form produk.</p>
      {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
    </div>
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium">Baris</legend>
      {draft.rows.map((r, i) => <div key={i} className="flex items-center gap-1.5">
        <Input className="h-8 w-36 shrink-0 sm:w-44" maxLength={SPEC_LIMITS.label} value={r.label} placeholder="Bahan" aria-label={`Nama baris ${i + 1}`} onChange={(e) => setRow(i, { label: e.target.value })} />
        <Input className="h-8 min-w-0 flex-1" maxLength={SPEC_LIMITS.value} value={r.value} placeholder="Katun combed 30s" aria-label={`Isi baris ${i + 1}`} onChange={(e) => setRow(i, { value: e.target.value })} />
        <Button type="button" size="icon" variant="ghost" className="size-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Naikkan"><ArrowUp /></Button>
        <Button type="button" size="icon" variant="ghost" className="size-8" disabled={i === draft.rows.length - 1} onClick={() => move(i, 1)} aria-label="Turunkan"><ArrowDown /></Button>
        <Button type="button" size="icon" variant="ghost" className="size-8" disabled={draft.rows.length === 1} onClick={() => setDraft({ ...draft, rows: draft.rows.filter((_, k) => k !== i) })} aria-label="Hapus baris"><X /></Button>
      </div>)}
      <Button type="button" size="sm" variant="outline" disabled={draft.rows.length >= SPEC_LIMITS.rows} onClick={() => setDraft({ ...draft, rows: [...draft.rows, { label: '', value: '' }] })}><Plus />Tambah Baris</Button>
      {errors.rows && <p className="text-sm text-destructive">{errors.rows}</p>}
    </fieldset>
    <DialogFooter><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
  </form>
}

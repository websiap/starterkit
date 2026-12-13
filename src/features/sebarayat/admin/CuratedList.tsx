/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import {
  CURATED_THEME_LABELS,
  CURATED_THEMES,
  type CuratedTheme,
  type CuratedVerse,
} from '../contract'

type FormState = {
  surah: string
  fromAyah: string
  toAyah: string
  theme: CuratedTheme
  title: string
  sortOrder: string
  active: boolean
}

const EMPTY_FORM: FormState = {
  surah: '3',
  fromAyah: '185',
  toAyah: '185',
  theme: 'ibadah',
  title: '',
  sortOrder: '0',
  active: true,
}

export default function CuratedList() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [themeFilter, setThemeFilter] = useState<'all' | CuratedTheme>('all')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<CuratedVerse | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [initialForm, setInitialForm] = useState<FormState>(EMPTY_FORM)
  const [deleting, setDeleting] = useState<CuratedVerse | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['sebarayat', 'admin', 'curated'],
    queryFn: () => request<{ items: CuratedVerse[] }>('/api/admin/sebarayat/curated'),
  })

  const items = data?.items ?? []

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (themeFilter !== 'all' && item.theme !== themeFilter) return false
      if (!q) return true
      const ref = `${item.surah}:${item.fromAyah}${item.toAyah > item.fromAyah ? `-${item.toAyah}` : ''}`
      return item.title.toLowerCase().includes(q) || ref.includes(q)
    })
  }, [items, search, themeFilter])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        surah: Number(form.surah),
        fromAyah: Number(form.fromAyah),
        toAyah: Number(form.toAyah || form.fromAyah),
        theme: form.theme,
        title: form.title,
        sortOrder: Number(form.sortOrder || 0),
        active: form.active,
      }
      if (editing) {
        return request(`/api/admin/sebarayat/curated/${editing.id}`, 'PUT', payload)
      }
      return request('/api/admin/sebarayat/curated', 'POST', payload)
    },
    onSuccess: () => {
      toast.success(editing ? 'Ayat pilihan diperbarui.' : 'Ayat pilihan ditambahkan.')
      setSheetOpen(false)
      void qc.invalidateQueries({ queryKey: ['sebarayat'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Gagal menyimpan.'),
  })

  const seedMutation = useMutation({
    mutationFn: () => request<{ inserted: number }>('/api/admin/sebarayat/curated/seed', 'POST', {}),
    onSuccess: (res) => {
      toast.success(`Berhasil memuat ${res.inserted} ayat pilihan bawaan.`)
      void qc.invalidateQueries({ queryKey: ['sebarayat'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Gagal memuat bawaan.'),
  })

  function openCreate() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setInitialForm(EMPTY_FORM)
    setSheetOpen(true)
  }

  function openEdit(item: CuratedVerse) {
    const next: FormState = {
      surah: String(item.surah),
      fromAyah: String(item.fromAyah),
      toAyah: String(item.toAyah),
      theme: item.theme,
      title: item.title,
      sortOrder: String(item.sortOrder),
      active: item.active,
    }
    setEditing(item)
    setForm(next)
    setInitialForm(next)
    setSheetOpen(true)
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ayat pilihan"
        description="Daftar ayat terkurasi per tema untuk fitur Acak Ayat & Pilih dari Daftar di editor publik."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={seedMutation.isPending} onClick={() => seedMutation.mutate()}>
              <Sparkles className="mr-1.5 size-4" />
              Muat bawaan
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="mr-1.5 size-4" />
              Tambah ayat
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari judul atau referensi (mis. 94:5)…"
          className="max-w-xs"
        />
        <select
          value={themeFilter}
          onChange={(e) => setThemeFilter(e.target.value as 'all' | CuratedTheme)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="all">Semua tema</option>
          {CURATED_THEMES.map((t) => (
            <option key={t} value={t}>{CURATED_THEME_LABELS[t].id}</option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Memuat daftar ayat pilihan…</p>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={items.length === 0 ? 'Belum ada ayat pilihan tersimpan' : 'Tidak ada hasil yang cocok'}
          description={
            items.length === 0
              ? 'Saat tabel kosong, editor publik otomatis memakai 37 ayat bawaan. Klik “Muat bawaan” bila ingin menyuntingnya.'
              : 'Ubah kata kunci pencarian atau filter tema.'
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Judul</th>
                <th className="px-4 py-2.5">Referensi</th>
                <th className="px-4 py-2.5">Tema</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-muted/20">
                  <td className="px-4 py-2.5 font-medium">{item.title}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {item.surah}:{item.fromAyah}{item.toAyah > item.fromAyah ? `–${item.toAyah}` : ''}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant="secondary">{CURATED_THEME_LABELS[item.theme].id}</Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={item.active ? 'default' : 'outline'}>
                      {item.active ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1">
                      <Button variant="ghost" size="icon-sm" onClick={() => openEdit(item)} aria-label="Edit">
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setDeleting(item)} aria-label="Hapus">
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={editing ? 'Edit ayat pilihan' : 'Tambah ayat pilihan'}
        description="Pastikan ayat atau rentang ayat (maks. 10 ayat) memiliki makna yang utuh."
        dirty={dirty}
        busy={saveMutation.isPending}
        onSubmit={() => saveMutation.mutate()}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cur-title">Judul singkat</Label>
            <Input
              id="cur-title"
              required
              maxLength={160}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Mis. Bersama kesulitan ada kemudahan"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cur-surah">Surah (1–114)</Label>
              <Input
                id="cur-surah"
                type="number"
                min={1}
                max={114}
                required
                value={form.surah}
                onChange={(e) => setForm((f) => ({ ...f, surah: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cur-from">Dari ayat</Label>
              <Input
                id="cur-from"
                type="number"
                min={1}
                required
                value={form.fromAyah}
                onChange={(e) => setForm((f) => ({ ...f, fromAyah: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cur-to">Sampai ayat</Label>
              <Input
                id="cur-to"
                type="number"
                min={1}
                required
                value={form.toAyah}
                onChange={(e) => setForm((f) => ({ ...f, toAyah: e.target.value }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cur-theme">Tema</Label>
              <select
                id="cur-theme"
                value={form.theme}
                onChange={(e) => setForm((f) => ({ ...f, theme: e.target.value as CuratedTheme }))}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {CURATED_THEMES.map((t) => (
                  <option key={t} value={t}>{CURATED_THEME_LABELS[t].id}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cur-order">Urutan</Label>
              <Input
                id="cur-order"
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
            />
            Aktif di editor publik
          </label>
        </div>
      </FormSheet>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => { if (!open) setDeleting(null) }}
        title="Hapus ayat pilihan?"
        description={deleting ? `“${deleting.title}” (${deleting.surah}:${deleting.fromAyah}) akan dihapus.` : ''}
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          if (!deleting) return
          await request(`/api/admin/sebarayat/curated/${deleting.id}`, 'DELETE')
          toast.success('Ayat pilihan dihapus.')
          void qc.invalidateQueries({ queryKey: ['sebarayat'] })
        }}
      />
    </div>
  )
}

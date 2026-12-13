/** @jsxImportSource react */
import { useState } from 'react'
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
import type { Reciter } from '../contract'

type FormState = {
  slug: string
  name: string
  audioBaseUrl: string
  quranComId: string
  sortOrder: string
  active: boolean
}

const EMPTY_FORM: FormState = {
  slug: '',
  name: '',
  audioBaseUrl: 'https://everyayah.com/data/',
  quranComId: '',
  sortOrder: '0',
  active: true,
}

export default function ReciterList() {
  const qc = useQueryClient()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<Reciter | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [initialForm, setInitialForm] = useState<FormState>(EMPTY_FORM)
  const [deleting, setDeleting] = useState<Reciter | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['sebarayat', 'admin', 'reciters'],
    queryFn: () => request<{ items: Reciter[] }>('/api/admin/sebarayat/reciters'),
  })

  const items = data?.items ?? []

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        slug: form.slug,
        name: form.name,
        audioBaseUrl: form.audioBaseUrl,
        quranComId: form.quranComId.trim() ? Number(form.quranComId) : null,
        sortOrder: Number(form.sortOrder || 0),
        active: form.active,
      }
      if (editing) {
        return request(`/api/admin/sebarayat/reciters/${editing.id}`, 'PUT', payload)
      }
      return request('/api/admin/sebarayat/reciters', 'POST', payload)
    },
    onSuccess: () => {
      toast.success(editing ? 'Data qari diperbarui.' : 'Qari ditambahkan.')
      setSheetOpen(false)
      void qc.invalidateQueries({ queryKey: ['sebarayat'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Gagal menyimpan.'),
  })

  const seedMutation = useMutation({
    mutationFn: () => request<{ inserted: number }>('/api/admin/sebarayat/reciters/seed', 'POST', {}),
    onSuccess: (res) => {
      toast.success(`Berhasil memuat ${res.inserted} qari bawaan.`)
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

  function openEdit(item: Reciter) {
    const next: FormState = {
      slug: item.slug,
      name: item.name,
      audioBaseUrl: item.audioBaseUrl,
      quranComId: item.quranComId ? String(item.quranComId) : '',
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
        title="Qari & audio murottal"
        description="Daftar qari yang tersedia di Mode Video (format URL audio per ayat: {url}/{SSS}{AAA}.mp3)."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={seedMutation.isPending} onClick={() => seedMutation.mutate()}>
              <Sparkles className="mr-1.5 size-4" />
              Muat bawaan
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="mr-1.5 size-4" />
              Tambah qari
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Memuat daftar qari…</p>
      ) : items.length === 0 ? (
        <EmptyState
          title="Belum ada qari tersimpan"
          description="Saat tabel kosong, aplikasi otomatis memakai 6 qari bawaan. Klik “Muat bawaan” bila ingin mengubahnya."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Nama</th>
                <th className="px-4 py-2.5">Slug</th>
                <th className="px-4 py-2.5">URL Audio</th>
                <th className="px-4 py-2.5">Quran.com ID</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-muted/20">
                  <td className="px-4 py-2.5 font-medium">{item.name}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{item.slug}</td>
                  <td className="max-w-xs truncate px-4 py-2.5 font-mono text-xs text-muted-foreground">{item.audioBaseUrl}</td>
                  <td className="px-4 py-2.5 text-xs">{item.quranComId ?? '—'}</td>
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
        title={editing ? 'Edit qari' : 'Tambah qari'}
        description="Pastikan URL audio mendukung CORS agar bisa diproses Web Audio di browser."
        dirty={dirty}
        busy={saveMutation.isPending}
        onSubmit={() => saveMutation.mutate()}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rec-name">Nama qari</Label>
            <Input
              id="rec-name"
              required
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Mis. Mishary Rasyid Alafasy"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-slug">Slug</Label>
            <Input
              id="rec-slug"
              required
              value={form.slug}
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
              placeholder="mis. alafasy"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-url">URL dasar audio MP3</Label>
            <Input
              id="rec-url"
              required
              value={form.audioBaseUrl}
              onChange={(e) => setForm((f) => ({ ...f, audioBaseUrl: e.target.value }))}
              placeholder="https://everyayah.com/data/Alafasy_128kbps"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-qcom">ID Quran.com (opsional)</Label>
              <Input
                id="rec-qcom"
                type="number"
                min={1}
                max={999}
                value={form.quranComId}
                onChange={(e) => setForm((f) => ({ ...f, quranComId: e.target.value }))}
                placeholder="Mis. 7 untuk Alafasy"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-order">Urutan</Label>
              <Input
                id="rec-order"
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
            Aktif di Mode Video
          </label>
        </div>
      </FormSheet>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => { if (!open) setDeleting(null) }}
        title="Hapus qari?"
        description={deleting ? `${deleting.name} akan dihapus dari daftar qari.` : ''}
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          if (!deleting) return
          await request(`/api/admin/sebarayat/reciters/${deleting.id}`, 'DELETE')
          toast.success('Qari dihapus.')
          void qc.invalidateQueries({ queryKey: ['sebarayat'] })
        }}
      />
    </div>
  )
}

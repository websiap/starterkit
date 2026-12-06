/** @jsxImportSource react */
// The media library (SPEC §3 "Media"): upload (downsized in the browser), alt text, where each image is used, delete.
// The same grid is the picker of the post editor (cover, image button). Images open through `/media/<id>`, which
// serves any image to an admin.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import { ALT_MAX, type MediaItem, type MediaUse } from '@/features/blog/media/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { date, request, RequestError } from '@/ui/shared'
import { fileSize, uploadMedia } from './upload'

const PAGE = 24

export default function MediaLibrary() {
  return <div className="space-y-6">
    <PageHeader title="Media" description="Gambar untuk sampul dan isi artikel. Gambar yang masih dipakai tidak bisa dihapus." />
    <MediaGrid />
  </div>
}

/** A searchable grid of images. `onPick` turns a click into a choice (the picker); without it, items can be edited and deleted. */
export function MediaGrid({ onPick, selected }: { onPick?: (item: MediaItem) => void; selected?: number | null }) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [alt, setAlt] = useState('')
  const [editing, setEditing] = useState<MediaItem | null>(null)
  const [removing, setRemoving] = useState<MediaItem | null>(null)
  const params = new URLSearchParams({ size: String(PAGE), page: String(page), ...(q ? { q } : {}) })
  const { data } = useQuery<ListPage<MediaItem>>({ queryKey: [`/api/admin/media?${params}`] })
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1

  async function upload(files: File[]) {
    if (!files.length) return
    setBusy(true)
    for (const file of files) {
      try {
        const item = await uploadMedia(file, alt || file.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').slice(0, ALT_MAX))
        if (onPick && files.length === 1) onPick(item)
      } catch (error) { toast.error(`${file.name}: ${error instanceof Error ? error.message : 'gagal diunggah.'}`) }
    }
    setAlt('')
    setBusy(false)
  }

  async function remove(item: MediaItem) {
    try { await request(`/api/admin/media/${item.id}`, 'DELETE'); toast.success('Gambar dihapus.') }
    catch (error) {
      const uses = error instanceof RequestError ? (error.data as { usedBy?: MediaUse[] }).usedBy : undefined
      throw new Error(uses ? `Masih dipakai: ${uses.map((use) => use.title).join(', ')}.` : error instanceof Error ? error.message : 'Gagal menghapus gambar.')
    }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-2">
      <div className="relative min-w-48 flex-1">
        <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Cari nama berkas atau teks alternatif…" value={q} onChange={(event) => { setQ(event.target.value); setPage(1) }} aria-label="Cari media" />
      </div>
      <Input className="min-w-48 flex-1" placeholder="Teks alternatif untuk unggahan berikutnya" maxLength={ALT_MAX} value={alt} onChange={(event) => setAlt(event.target.value)} aria-label="Teks alternatif" />
      <Button asChild disabled={busy}>
        <label className="cursor-pointer">
          <Upload />{busy ? 'Mengunggah…' : 'Unggah gambar'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple={!onPick} className="sr-only" disabled={busy}
            onChange={(event) => { void upload([...event.target.files ?? []]); event.target.value = '' }} />
        </label>
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, GIF, atau AVIF, paling besar 5 MB. Foto diperkecil ke sisi terpanjang 1.600 px (WebP) sebelum diunggah; GIF dan AVIF dikirim apa adanya.</p>
    {data?.items.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">{q ? 'Tidak ada gambar yang cocok.' : 'Pustaka media masih kosong.'}</p>}
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {data?.items.map((item) => <li key={item.id} className={`overflow-hidden rounded-lg border bg-card ${selected === item.id ? 'ring-2 ring-primary' : ''}`}>
        <button type="button" className="block aspect-[4/3] w-full bg-muted" onClick={() => (onPick ? onPick(item) : setEditing(item))} aria-label={onPick ? `Pilih ${item.alt || item.fileName}` : `Ubah ${item.fileName}`}>
          <img src={item.url} alt="" loading="lazy" className="size-full object-cover" />
        </button>
        <div className="flex items-start justify-between gap-2 p-2 text-xs">
          <div className="min-w-0">
            <p className="truncate font-medium" title={item.alt || item.fileName}>{item.alt || <span className="text-amber-700 dark:text-amber-400">Tanpa teks alternatif</span>}</p>
            <p className="truncate text-muted-foreground">#{item.id} · {fileSize(item.size)} · {item.uses ? `dipakai ${item.uses}×` : 'belum dipakai'}</p>
            {!onPick && <p className="text-muted-foreground">{date.format(new Date(item.createdAt))}</p>}
          </div>
          {!onPick && <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`Hapus ${item.fileName}`} disabled={item.uses > 0} title={item.uses ? 'Masih dipakai' : 'Hapus'} onClick={() => setRemoving(item)}><Trash2 /></Button>}
        </div>
      </li>)}
    </ul>
    {pages > 1 && <div className="flex items-center justify-end gap-2 text-sm">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</Button>
      <span className="text-muted-foreground">Halaman {page} dari {pages}</span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Berikutnya</Button>
    </div>}
    {editing && <MediaDetail id={editing.id} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${removing?.fileName ?? ''}?`} description="Gambar yang sudah dihapus tidak bisa dikembalikan." onConfirm={() => removing && remove(removing)} />
  </div>
}

/** One image: its alt text and where it is used. */
function MediaDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data } = useQuery<MediaItem & { usedBy: MediaUse[] }>({ queryKey: [`/api/admin/media/${id}`] })
  const [alt, setAlt] = useState<string | null>(null)
  const value = alt ?? data?.alt ?? ''
  async function save() {
    try { await request(`/api/admin/media/${id}`, 'PUT', { alt: value }); toast.success('Teks alternatif tersimpan.'); onClose() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{data?.fileName ?? 'Gambar'}</DialogTitle><DialogDescription>Teks alternatif dibacakan pembaca layar dan dipakai saat gambar disisipkan.</DialogDescription></DialogHeader>
      {data && <>
        <img src={data.url} alt={data.alt} className="max-h-72 w-full rounded-md bg-muted object-contain" />
        <p className="text-xs text-muted-foreground">Markdown: <code>![{value}]({data.url})</code></p>
        <div className="flex gap-2"><Input maxLength={ALT_MAX} value={value} onChange={(event) => setAlt(event.target.value)} aria-label="Teks alternatif" /><Button onClick={() => void save()}>Simpan</Button></div>
        <div className="text-sm"><p className="font-medium">Dipakai di</p>
          {data.usedBy.length ? <ul className="list-disc pl-5">{data.usedBy.map((use) => <li key={`${use.owner}-${use.id}`}>
            <Link className="text-primary hover:underline" to={use.owner === 'post' ? `/admin/posts/${use.id}/edit` : `/admin/pages/${use.id}/edit`} onClick={onClose}>{use.title}</Link> <span className="text-muted-foreground">({use.owner === 'post' ? 'artikel' : 'halaman'})</span>
          </li>)}</ul> : <p className="text-muted-foreground">Belum dipakai.</p>}
        </div>
      </>}
    </DialogContent>
  </Dialog>
}

/** The editor's picker: the grid in a dialog. */
export function MediaPicker({ open, onOpenChange, onPick, selected, title }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (item: MediaItem) => void; selected?: number | null; title: string }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Pilih gambar dari pustaka, atau unggah yang baru.</DialogDescription></DialogHeader>
      <MediaGrid onPick={(item) => { onPick(item); onOpenChange(false) }} selected={selected} />
    </DialogContent>
  </Dialog>
}

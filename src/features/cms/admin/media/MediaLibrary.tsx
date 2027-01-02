/** @jsxImportSource react */
// The admin media library: upload, browse, and delete images. Images open through the admin-only file route.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { mediaDetail } from '@/features/cms/admin/labels'
import { useAdvanced } from '@/features/cms/admin/NavSync'
import { date, request } from '@/ui/shared'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { mediaUrl, uploadMedia } from './upload'

const PAGE = 48

/** A searchable grid of media. `onPick` turns a click into a choice (the image picker); without it, items can be deleted. */
export function MediaGrid({ onPick, selected, chosen }: {
  onPick?: (item: MediaItem, uploaded?: boolean) => void; selected?: number | null
  /** Set when several pictures are picked: `onPick` then takes one in or out. */
  chosen?: number[]
}) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<MediaItem | null>(null)
  const advanced = useAdvanced()
  const params = new URLSearchParams({ size: String(PAGE), page: String(page), ...(q ? { q } : {}) })
  const { data } = useQuery<ListPage<MediaItem>>({ queryKey: [`/api/admin/media?${params}`] })
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1

  async function upload(files: File[]) {
    if (!files.length) return
    setBusy(true)
    for (const file of files) {
      try {
        const item = await uploadMedia(file)
        if (onPick && (chosen || files.length === 1)) onPick(item, true)
      } catch (error) { toast.error(`${file.name}: ${error instanceof Error ? error.message : 'gagal diunggah.'}`) }
    }
    setBusy(false)
  }

  async function remove(item: MediaItem) {
    try { await request(`/api/admin/media/${item.id}`, 'DELETE'); toast.success('Gambar dihapus.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus gambar.') }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1">
        <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Cari nama berkas…" value={q} onChange={event => { setQ(event.target.value); setPage(1) }} aria-label="Cari media" />
      </div>
      <Button asChild disabled={busy}>
        <label className="cursor-pointer">
          <Upload />{busy ? 'Mengunggah…' : 'Unggah gambar'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple={!onPick || !!chosen} className="sr-only" disabled={busy} onChange={event => { void upload([...event.target.files ?? []]); event.target.value = '' }} />
        </label>
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, GIF, atau AVIF, paling besar 5 MB. Foto besar diperkecil dulu sebelum diunggah.</p>
    {data?.items.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">{q ? 'Tidak ada gambar yang cocok.' : 'Pustaka media masih kosong.'}</p>}
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {data?.items.map(item => <li key={item.id} className={`overflow-hidden rounded-lg border bg-card ${selected === item.id || chosen?.includes(item.id) ? 'ring-2 ring-primary' : ''}`}>
        <button type="button" className="block aspect-[4/3] w-full bg-muted" onClick={() => onPick?.(item)} disabled={!onPick} aria-pressed={chosen ? chosen.includes(item.id) : undefined} aria-label={onPick ? `Pilih ${item.fileName}` : item.fileName}>
          <img src={mediaUrl(item.id)} alt="" loading="lazy" className="size-full object-cover" />
        </button>
        <div className="flex items-start justify-between gap-2 p-2 text-xs">
          <div className="min-w-0">
            <p className="truncate font-medium" title={item.fileName}>{item.fileName}</p>
            <p className="text-muted-foreground">{mediaDetail(item, advanced)}</p>
            {!onPick && <p className="text-muted-foreground">{date.format(new Date(item.createdAt))}{item.createdBy && ` · ${item.createdBy}`}</p>}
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
    <AlertDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus “{removing?.fileName}”?</AlertDialogTitle>
          <AlertDialogDescription>Berkasnya ikut dihapus dari penyimpanan dan tidak bisa dikembalikan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (removing) void remove(removing) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}

export default function MediaLibrary() {
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Media</h1>
      <p className="text-sm text-muted-foreground">Gambar untuk isi situsmu. Gambar yang masih dipakai draf atau halaman terbit tidak bisa dihapus.</p>
    </div>
    <MediaGrid />
  </div>
}

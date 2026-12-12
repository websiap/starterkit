/** @jsxImportSource react */
// Media: upload images, videos, and audio (in parts, with progress), see the room left, delete what no slide uses.
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Music } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { queryClient, request } from '@/ui/shared'
import type { Media, MediaList } from '../contract'
import { duration } from '../lib/audio'
import { MEDIA_ACCEPT, MEDIA_TYPES, megabytes } from '../lib/media'
import { shrinkImage, uploadMedia } from './upload'

const MEDIA = '/api/admin/mizwala/media'
export const fileUrl = (id: string) => `${MEDIA}/${id}/file`

export function MediaThumb({ media, className = '' }: { media: Pick<Media, 'id' | 'kind' | 'ready'>; className?: string }) {
  if (!media.ready) return <div className={`grid place-items-center bg-muted text-xs text-muted-foreground ${className}`}>Belum selesai</div>
  if (media.kind === 'image') return <img src={fileUrl(media.id)} alt="" loading="lazy" className={`object-cover ${className}`} />
  if (media.kind === 'video') return <video src={`${fileUrl(media.id)}#t=1`} preload="metadata" muted className={`bg-black object-cover ${className}`} />
  return <div className={`grid place-items-center bg-muted ${className}`}><Music className="size-8 text-muted-foreground" aria-hidden /></div>
}

export default function MediaLibraryPage() {
  const { data, error } = useQuery<MediaList>({ queryKey: [MEDIA] })
  const input = useRef<HTMLInputElement>(null)
  const [uploads, setUploads] = useState<{ name: string; progress: number }[]>([])
  const [busy, setBusy] = useState(false)

  async function upload(files: FileList | null) {
    if (!files?.length) return
    const list = [...files]
    setUploads(list.map(file => ({ name: file.name, progress: 0 })))
    let ok = 0
    for (const [index, original] of list.entries()) {
      const progress = (value: number) => setUploads(current => current.map((item, i) => i === index ? { ...item, progress: value } : item))
      try {
        const file = await shrinkImage(original)
        await uploadMedia(file, progress)
        ok++
      } catch (failure) {
        toast.error(`${original.name}: ${failure instanceof Error ? failure.message : 'gagal diunggah.'}`)
        progress(-1)
      }
    }
    if (ok) toast.success(`${ok} file terunggah.`)
    setUploads([])
    void queryClient.invalidateQueries({ queryKey: [MEDIA] })
    if (input.current) input.current.value = ''
  }

  async function remove(media: Media) {
    if (!window.confirm(`Hapus "${media.name}"?`)) return
    setBusy(true)
    try { await request(`${MEDIA}/${media.id}`, 'DELETE'); toast.success('Media dihapus.') } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menghapus.') } finally { setBusy(false) }
  }

  const share = data ? Math.min(100, (data.usedBytes / data.budgetBytes) * 100) : 0
  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Media</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Gambar dan video untuk slide, audio untuk adzan dan murottal (menu Audio). TV mengunduh semuanya, jadi tetap tampil tanpa internet. Gambar diperkecil otomatis sebelum diunggah. Video: MP4 (H.264). File media tidak ikut di file Backup (hanya daftarnya): simpan file aslinya di komputer pengurus.</p></div>

    <Card>
      <CardHeader><CardTitle>Unggah</CardTitle>
        <CardDescription>{data ? `Terpakai ${megabytes(data.usedBytes)} dari ${megabytes(data.budgetBytes)}. Batas ruang diatur di Pengaturan umum → Media.` : 'Memuat…'}</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label="Ruang media terpakai" aria-valuenow={Math.round(share)} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full ${share > 90 ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${share}%` }} /></div>
        <input ref={input} type="file" multiple accept={MEDIA_ACCEPT} className="sr-only" id="media-files" onChange={event => void upload(event.target.files)} />
        <Button type="button" disabled={uploads.length > 0} onClick={() => input.current?.click()}>Pilih file…</Button>
        {uploads.length > 0 && <ul className="space-y-2" aria-live="polite">{uploads.map((item, i) => <li key={i} className="text-sm">
          <div className="flex justify-between gap-3"><span className="truncate">{item.name}</span><span className="tabular-nums text-muted-foreground">{item.progress < 0 ? 'Gagal' : `${Math.round(item.progress * 100)}%`}</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${Math.max(0, item.progress) * 100}%` }} /></div>
        </li>)}</ul>}
      </CardContent>
    </Card>

    {error ? <p role="alert" className="text-sm text-destructive">{error.message}</p> : !data ? <p role="status" className="text-sm text-muted-foreground">Memuat…</p> :
      data.media.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada media.</p> :
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{data.media.map(media => <li key={media.id} className="overflow-hidden rounded-lg border bg-card">
        <MediaThumb media={media} className="aspect-video w-full" />
        <div className="space-y-2 p-3 text-sm">
          <p className="truncate font-medium" title={media.name}>{media.name}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{MEDIA_TYPES[media.mime]?.label ?? media.mime} · {megabytes(media.size)}{media.durationS ? ` · ${duration(media.durationS)}` : ''}</span>
            {media.slides > 0 && <Badge variant="secondary">Dipakai {media.slides}×</Badge>}
            {!media.ready && <Badge variant="outline">Unggahan terputus</Badge>}
          </div>
          <Button variant="ghost" size="sm" className="-ml-2" disabled={busy} onClick={() => void remove(media)}>{media.ready ? 'Hapus' : 'Batalkan unggahan'}</Button>
        </div>
      </li>)}</ul>}
  </div>
}

/** @jsxImportSource react */
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Camera, ChevronLeft, ChevronRight, Image as ImageIcon, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/ui/components/dialog'
import { cn } from '@/ui/utils'
import { MAX_PHOTOS } from '../contract'
import { shrink } from './device'
import { store } from './store'

export type Picked = { blob: Blob; thumb: Blob; url: string }

/** Photos chosen in a form, already shrunk. */
export function usePhotos() {
  const [photos, setPhotos] = useState<Picked[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), [])
  async function add(files: File[]) {
    setError('')
    setBusy(true)
    try {
      for (const file of files.slice(0, MAX_PHOTOS - photos.length)) {
        const picked = await shrink(file)
        const url = URL.createObjectURL(picked.thumb)
        urls.current.push(url)
        setPhotos((current) => [...current, { ...picked, url }])
      }
      if (files.length > MAX_PHOTOS - photos.length) setError(`Maksimal ${MAX_PHOTOS} foto.`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Foto gagal diproses.') }
    setBusy(false)
  }
  return { photos, busy, error, add, remove: (url: string) => setPhotos((current) => current.filter((photo) => photo.url !== url)) }
}

export function PhotoPicker({ picker, disabled }: { picker: ReturnType<typeof usePhotos>; disabled: boolean }) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const off = disabled || picker.busy || picker.photos.length >= MAX_PHOTOS
  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...event.target.files ?? []]
    event.target.value = '' // the same file again still fires a change
    void picker.add(files)
  }
  return <div className="space-y-2">
    <p className="text-sm font-medium">Foto <span className="font-normal text-muted-foreground">(opsional, maksimal {MAX_PHOTOS})</span></p>
    {picker.photos.length > 0 && <ul className="flex flex-wrap gap-2">{picker.photos.map((photo, index) => <li key={photo.url} className="relative">
      <img src={photo.url} alt={`Foto ${index + 1}`} className="size-20 rounded-lg object-cover" />
      <button type="button" aria-label={`Hapus foto ${index + 1}`} disabled={disabled} onClick={() => picker.remove(photo.url)} className="absolute -top-2 -right-2 grid size-7 place-items-center rounded-full bg-foreground text-background"><X className="size-4" /></button>
    </li>)}</ul>}
    <div className="flex gap-2">
      <Button type="button" variant="outline" className="h-11 flex-1" disabled={off} onClick={() => camera.current?.click()}><Camera />Kamera</Button>
      <Button type="button" variant="outline" className="h-11 flex-1" disabled={off} onClick={() => gallery.current?.click()}><ImageIcon />Galeri</Button>
    </div>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chosen} />
    <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={chosen} aria-label="Pilih foto" />
    {picker.busy && <p role="status" className="text-sm text-muted-foreground">Memproses foto…</p>}
    {picker.error && <p role="alert" className="text-sm text-destructive">{picker.error}</p>}
  </div>
}

/** A file's address: this device's copy while it waits to be sent, else the server's. */
export function useFileUrl(id: string, thumb = false): { url: string | null; waiting: boolean } {
  const [source, setSource] = useState<{ url: string | null; waiting: boolean }>({ url: null, waiting: false })
  useEffect(() => {
    let url: string | null = null
    let gone = false
    void store.file(id).catch(() => null).then((file) => {
      if (gone) return
      const blob = file && (thumb ? file.thumb ?? file.blob : file.blob)
      if (blob) url = URL.createObjectURL(blob)
      setSource({ url: url ?? `/api/posjaga/files/${id}${thumb ? '?thumb=1' : ''}`, waiting: url !== null })
    })
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [id, thumb])
  return source
}

function Photo({ id, thumb, className, alt }: { id: string; thumb?: boolean; className: string; alt: string }) {
  const { url } = useFileUrl(id, thumb)
  const [failed, setFailed] = useState(false)
  if (failed) return <span className={cn(className, 'grid place-items-center bg-muted p-1 text-center text-[11px] text-muted-foreground')}>Foto perlu koneksi</span>
  return url ? <img src={url} alt={alt} className={className} onError={() => setFailed(true)} /> : <span className={cn(className, 'bg-muted')} />
}

/** Thumbnails that open full screen. */
export function PhotoStrip({ ids, label = 'Foto' }: { ids: string[]; label?: string }) {
  const [open, setOpen] = useState<number | null>(null)
  if (!ids.length) return null
  const step = (by: number) => setOpen((current) => current === null ? null : (current + by + ids.length) % ids.length)
  return <>
    <ul className="flex flex-wrap gap-2">{ids.map((id, index) => <li key={id}>
      <button type="button" onClick={() => setOpen(index)} className="block overflow-hidden rounded-lg border"><Photo id={id} thumb className="size-20 object-cover" alt={`${label} ${index + 1}, buka`} /></button>
    </li>)}</ul>
    <Dialog open={open !== null} onOpenChange={(next) => { if (!next) setOpen(null) }}>
      <DialogContent className="max-w-[min(100vw-1rem,56rem)] p-2" onKeyDown={(event) => { if (event.key === 'ArrowRight') step(1); if (event.key === 'ArrowLeft') step(-1) }}>
        <DialogTitle className="px-2 pt-2 text-sm">{label} {(open ?? 0) + 1} dari {ids.length}</DialogTitle>
        <DialogDescription className="sr-only">Foto ukuran penuh</DialogDescription>
        {open !== null && <Photo key={ids[open]} id={ids[open]!} className="max-h-[75dvh] min-h-40 w-full rounded object-contain" alt={`${label} ${open + 1}`} />}
        {ids.length > 1 && <div className="flex justify-between">
          <Button variant="ghost" size="icon" aria-label="Foto sebelumnya" onClick={() => step(-1)}><ChevronLeft /></Button>
          <Button variant="ghost" size="icon" aria-label="Foto berikutnya" onClick={() => step(1)}><ChevronRight /></Button>
        </div>}
      </DialogContent>
    </Dialog>
  </>
}

export function AudioClip({ id }: { id: string }) {
  const { url } = useFileUrl(id)
  return url ? <audio controls preload="none" src={url} className="h-11 w-full" aria-label="Rekaman suara" /> : null
}

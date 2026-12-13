/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { PRODUCT_LIMITS } from '@/features/shopkit/contract'
import { compressImage } from '@/features/shopkit/image'
import { Button } from '@/ui/components/button'

export async function uploadImage(file: File): Promise<string> {
  const blob = await compressImage(file)
  const form = new FormData()
  form.append('file', blob, blob.type === 'image/webp' ? 'image.webp' : 'image.jpg')
  const response = await fetch('/api/admin/shopkit/media', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as { key?: string; error?: string }
  if (!response.ok || !data.key) throw new Error(data.error ?? 'Gagal mengunggah gambar.')
  return data.key
}

/** Up to `max` images (10 by default); the first is the main one. Upload, reorder with the arrows, remove. */
export function ImagesField({ value, onChange, disabled, error, max = PRODUCT_LIMITS.images }: { value: string[]; onChange: (keys: string[]) => void; disabled?: boolean; error?: string; max?: number }) {
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(0)
  const room = max - value.length

  async function add(files: FileList | null) {
    const chosen = [...(files ?? [])].slice(0, room)
    if (!chosen.length) return
    setUploading(chosen.length)
    const keys: string[] = []
    for (const file of chosen) {
      try { keys.push(await uploadImage(file)) } catch (failure) { toast.error(`${file.name}: ${failure instanceof Error ? failure.message : 'gagal diunggah.'}`) }
      setUploading((n) => n - 1)
    }
    onChange([...value, ...keys])
    if (input.current) input.current.value = ''
  }

  const move = (from: number, to: number) => {
    const next = [...value]
    const [key] = next.splice(from, 1)
    next.splice(to, 0, key!)
    onChange(next)
  }

  return <div className="space-y-2">
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {value.map((key, i) => <figure key={key} className="group relative aspect-square overflow-hidden rounded-md border bg-muted">
        <img src={`/media/${key}`} alt={`Gambar ${i + 1}`} className="size-full object-cover" />
        {i === 0 && <figcaption className="absolute left-1 top-1 rounded bg-background/90 px-1.5 text-[11px] font-medium">Utama</figcaption>}
        <div className="absolute inset-x-1 bottom-1 flex justify-between opacity-100 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          <Button type="button" size="icon" variant="secondary" className="size-7" disabled={disabled || i === 0} aria-label={`Geser gambar ${i + 1} ke kiri`} onClick={() => move(i, i - 1)}><ChevronLeft /></Button>
          <Button type="button" size="icon" variant="secondary" className="size-7" disabled={disabled} aria-label={`Hapus gambar ${i + 1}`} onClick={() => onChange(value.filter((k) => k !== key))}><X /></Button>
          <Button type="button" size="icon" variant="secondary" className="size-7" disabled={disabled || i === value.length - 1} aria-label={`Geser gambar ${i + 1} ke kanan`} onClick={() => move(i, i + 1)}><ChevronRight /></Button>
        </div>
      </figure>)}
      {room > 0 && <button type="button" disabled={disabled || uploading > 0} onClick={() => input.current?.click()}
        className="grid aspect-square place-items-center rounded-md border border-dashed text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-50">
        <span className="flex flex-col items-center gap-1 text-xs">{uploading ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}{uploading ? 'Mengunggah…' : 'Tambah'}</span>
      </button>}
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} hidden onChange={(event) => void add(event.target.files)} />
    <p className="text-xs text-muted-foreground">JPG, PNG, atau WebP, maks. 2 MB per gambar{max > 1 ? `, sampai ${max} gambar. Gambar pertama jadi gambar utama.` : '.'}</p>
    {error && <p className="text-xs text-destructive">{error}</p>}
  </div>
}

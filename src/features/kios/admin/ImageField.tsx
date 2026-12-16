/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { uploadImage } from '../app/image'

/** One uploaded image: pick a file (JPG, PNG, WebP, GIF, at most 2 MB), see it, remove it. `value` is its R2 key. */
export function ImageField({ id, value, onChange, onError }: { id: string; value: string; onChange: (key: string) => void; onError: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  async function pick(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try { onChange(await uploadImage(file)) } catch (e) { onError(e instanceof Error ? e.message : 'Gagal mengunggah gambar.') } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  return <div className="flex items-center gap-3">
    {value
      ? <img src={`/media/${value}`} alt="" className="size-20 shrink-0 rounded-lg border object-cover" />
      : <div className="flex size-20 shrink-0 items-center justify-center rounded-lg border border-dashed text-muted-foreground"><ImagePlus className="size-6" /></div>}
    <div className="flex flex-wrap gap-2">
      <input ref={input} id={id} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : <ImagePlus />}{value ? 'Ganti gambar' : 'Pilih gambar'}
      </Button>
      {value && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onChange('')}><X />Hapus</Button>}
    </div>
  </div>
}

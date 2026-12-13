/** @jsxImportSource react */
// The product form's Produk Digital card: files (uploaded privately), links, and a note the buyer gets once paid.
import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, FileDown, Link2, Loader2, Plus, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { DIGITAL_LIMITS, type DigitalFile } from '@/features/shopkit/contract'
import { formatNumber } from '@/features/shopkit/format'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Field } from './fields'

const sizeText = (bytes: number) => bytes >= 1024 * 1024 ? `${formatNumber(Math.round(bytes / 104_857.6) / 10)} MB` : `${formatNumber(Math.max(1, Math.round(bytes / 1024)))} KB`

async function upload(file: File): Promise<DigitalFile> {
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await fetch('/api/admin/shopkit/digital-files', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as { key?: string; name?: string; size?: number; error?: string }
  if (!response.ok || !data.key) throw new Error(data.error ?? 'Gagal mengunggah file.')
  return { kind: 'file', key: data.key, name: data.name ?? file.name, size: data.size ?? file.size }
}

export function DigitalFields({ files, note, onFiles, onNote, errors, disabled }: {
  files: DigitalFile[]; note: string; onFiles: (files: DigitalFile[]) => void; onNote: (note: string) => void
  errors: Record<string, string>; disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const room = DIGITAL_LIMITS.files - files.length

  async function add(list: FileList | null) {
    if (!list?.length) return
    setUploading(true)
    const added: DigitalFile[] = []
    for (const file of [...list].slice(0, room)) {
      if (file.size > DIGITAL_LIMITS.bytes) { toast.error(`${file.name}: lebih dari 25 MB. Tambahkan sebagai link.`); continue }
      try { added.push(await upload(file)) } catch (failure) { toast.error(`${file.name}: ${failure instanceof Error ? failure.message : 'gagal diunggah.'}`) }
    }
    setUploading(false)
    if (input.current) input.current.value = ''
    if (added.length) onFiles([...files, ...added])
  }
  const update = (i: number, patch: Partial<DigitalFile>) => onFiles(files.map((f, k) => (k === i ? { ...f, ...patch } as DigitalFile : f)))
  const move = (i: number, by: -1 | 1) => { const next = [...files]; [next[i], next[i + by]] = [next[i + by]!, next[i]!]; onFiles(next) }

  return <Card><CardHeader><CardTitle>Produk Digital</CardTitle></CardHeader><CardContent className="space-y-4">
    <p className="text-sm text-muted-foreground">Pembeli menerima file, link, dan catatan ini lewat email dan halaman invoice begitu ordernya Terbayar. Tidak ada pengiriman barang.</p>
    {files.length > 0 && <ul className="divide-y rounded-lg border">{files.map((f, i) => <li key={i} className="flex items-center gap-2 px-3 py-2">
      {f.kind === 'file' ? <FileDown className="size-4 shrink-0 text-muted-foreground" aria-label="File" /> : <Link2 className="size-4 shrink-0 text-muted-foreground" aria-label="Link" />}
      <div className="min-w-0 flex-1 space-y-1">
        <Input className="h-8" maxLength={DIGITAL_LIMITS.name} value={f.name} aria-label={`Nama ${f.kind === 'file' ? 'file' : 'link'} ${i + 1}`} onChange={(e) => update(i, { name: e.target.value })} />
        {f.kind === 'link'
          ? <Input className="h-8" maxLength={DIGITAL_LIMITS.url} value={f.url} placeholder="https://…" aria-label={`Alamat link ${i + 1}`} onChange={(e) => update(i, { url: e.target.value })} />
          : <p className="text-xs text-muted-foreground">{sizeText(f.size)} · tersimpan privat, hanya bisa diunduh pembeli yang sudah bayar</p>}
      </div>
      <Button type="button" size="icon" variant="ghost" className="size-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Naikkan"><ArrowUp /></Button>
      <Button type="button" size="icon" variant="ghost" className="size-8" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label="Turunkan"><ArrowDown /></Button>
      <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => onFiles(files.filter((_, k) => k !== i))} aria-label="Hapus"><X /></Button>
    </li>)}</ul>}
    <div className="flex flex-wrap gap-2">
      <input ref={input} type="file" multiple className="hidden" onChange={(e) => void add(e.target.files)} />
      <Button type="button" variant="outline" size="sm" disabled={disabled || uploading || room <= 0} onClick={() => input.current?.click()}>
        {uploading ? <><Loader2 className="animate-spin" />Mengunggah…</> : <><Upload />Unggah File</>}</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled || room <= 0} onClick={() => onFiles([...files, { kind: 'link', name: '', url: '' }])}><Plus />Tambah Link</Button>
      <span className="self-center text-xs text-muted-foreground">File maks. 25 MB; yang lebih besar, unggah ke Google Drive lalu tambahkan link.</span>
    </div>
    {errors.digitalFiles && <p className="text-sm text-destructive">{errors.digitalFiles}</p>}
    <Field id="digitalNote" label="Catatan untuk pembeli" error={errors.digitalNote} hint="Opsional, misalnya kode lisensi, kata sandi file, atau cara memakai.">
      <Textarea id="digitalNote" className="min-h-24" maxLength={DIGITAL_LIMITS.note} value={note} onChange={(e) => onNote(e.target.value)} />
    </Field>
  </CardContent></Card>
}

/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { FileUp, Link2, Loader2, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { send } from '@/ui/shared'
import { FILE_LIMITS, FILE_MESSAGES, type ProductFile } from '../files'

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

async function uploadFile(file: File): Promise<ProductFile> {
  if (file.size > FILE_LIMITS.fileBytes) throw new Error(FILE_MESSAGES.fileTooLarge)
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await send('/api/admin/kios/file', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as { key?: string; name?: string; size?: number; error?: string }
  if (!response.ok || !data.key) throw new Error(response.status === 413 ? FILE_MESSAGES.fileTooLarge : data.error ?? 'Gagal mengunggah file.')
  return { kind: 'upload', key: data.key, name: data.name ?? file.name, size: data.size ?? file.size }
}

/** The files and links of a product or an add-on. `onBusy` tells the form an upload runs, so it is not saved without it. */
export function FilesField({ id, files, max, tooMany, onChange, onError, onBusy }: {
  id: string; files: ProductFile[]; max: number; tooMany: string
  onChange: (update: (files: ProductFile[]) => ProductFile[]) => void; onError: (message: string) => void; onBusy: (busy: boolean) => void
}) {
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const setFile = (i: number, changes: Partial<ProductFile>) => onChange((all) => all.map((f, j) => (j === i ? { ...f, ...changes } as ProductFile : f)))

  async function upload(list: FileList | null) {
    if (!list?.length) return
    setUploading(true); onBusy(true); onError('')
    try {
      if (files.length + list.length > max) throw new Error(tooMany)
      for (const file of [...list]) { const added = await uploadFile(file); onChange((all) => [...all, added]) }
    } catch (e) { onError(e instanceof Error ? e.message : 'Gagal mengunggah file.') } finally {
      setUploading(false); onBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return <>
    {files.length === 0 && <p className="text-sm text-muted-foreground">Belum ada file atau link.</p>}
    <ul className="space-y-2">
      {files.map((file, i) => <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
        <Badge variant="secondary">{file.kind === 'upload' ? `File · ${size(file.size)}` : 'Link'}</Badge>
        <Input aria-label="Nama" placeholder="Nama" className="min-w-0 flex-1 basis-40" maxLength={FILE_LIMITS.fileName} value={file.name} onChange={(e) => setFile(i, { name: e.target.value })} />
        {file.kind === 'link' && <Input aria-label="Alamat link" placeholder="https://" inputMode="url" className="min-w-0 flex-[2] basis-52" value={file.url} onChange={(e) => setFile(i, { url: e.target.value })} />}
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Hapus file" onClick={() => onChange((all) => all.filter((_, j) => j !== i))}><Trash2 /></Button>
      </li>)}
    </ul>
    <div className="flex flex-wrap gap-2">
      <input ref={input} id={id} type="file" multiple className="sr-only" aria-label="Unggah file" onChange={(e) => void upload(e.target.files)} />
      <Button type="button" variant="outline" disabled={uploading || files.length >= max} onClick={() => input.current?.click()}>{uploading ? <Loader2 className="animate-spin" /> : <FileUp />}Unggah file</Button>
      <Button type="button" variant="outline" disabled={files.length >= max} onClick={() => onChange((all) => [...all, { kind: 'link', name: '', url: '' }])}><Link2 />Tambah link</Button>
    </div>
  </>
}

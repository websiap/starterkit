/** @jsxImportSource react */
// A text field with the few marks a question needs: bold, italic, a formula, and an image.
import { useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bold, ImagePlus, Italic, Loader2, Sigma } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { failed } from './Ask'
import { filesOn, uploadFile } from './upload'

/** Whether this app can store files. True until known, so nothing jumps on a normal page. */
export const useFiles = () => useQuery({ queryKey: ['/api/ujian/files'], queryFn: filesOn, staleTime: Infinity }).data?.on ?? true

export function TextArea({ value, onChange, className, extra, ...props }: { id: string; value: string; onChange: (value: string) => void; className?: string; maxLength: number; onBlur?: () => void; placeholder?: string
  /** More buttons: each gets a function that puts text around the selection. */
  extra?: (insert: (before: string, after?: string) => void) => ReactNode }) {
  const field = useRef<HTMLTextAreaElement>(null), picker = useRef<HTMLInputElement>(null), latest = useRef(value), [busy, setBusy] = useState(false), files = useFiles()
  latest.current = value
  function insert(before: string, after = '') {
    const { selectionStart: from, selectionEnd: to } = field.current!, now = latest.current
    onChange(now.slice(0, from) + before + now.slice(from, to) + after + now.slice(to))
    requestAnimationFrame(() => { field.current?.focus(); field.current?.setSelectionRange(from + before.length, to + before.length) })
  }
  async function picture(file: File) { setBusy(true); try { const { id } = await uploadFile('image', file); insert(`${latest.current && !latest.current.slice(0, field.current!.selectionStart).endsWith('\n') ? '\n' : ''}![](file:${id})\n`) } catch (error) { failed(error) } finally { setBusy(false) } }
  const tool = (label: string, icon: ReactNode, run: () => void, text = '') => <Button type="button" variant="ghost" size="sm" aria-label={label} title={label} onClick={run}>{icon}{text}</Button>
  return <div className="rounded-md border border-input bg-card focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
    <div className="flex flex-wrap gap-0.5 border-b p-1">
      {tool('Tebal', <Bold />, () => insert('**', '**'))}{tool('Miring', <Italic />, () => insert('*', '*'))}{tool('Rumus', <Sigma />, () => insert('$', '$'), 'Rumus')}
      {files && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => picker.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <ImagePlus />}Gambar</Button>}{extra?.(insert)}
    </div>
    <textarea ref={field} value={value} onChange={event => onChange(event.target.value)} className={cn('block min-h-32 w-full resize-y bg-transparent px-3 py-2 text-base outline-none md:text-sm', className)} {...props} />
    <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void picture(file) }} />
  </div>
}
export const NoFiles = () => useFiles() ? null : <p role="note" className="rounded-md bg-muted px-3 py-2 text-sm">Gambar dan audio belum bisa dipakai, karena penyimpanan file (Cloudflare R2) belum aktif. Soal tanpa gambar tetap bisa dibuat.</p>

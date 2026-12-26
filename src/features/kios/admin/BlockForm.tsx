/** @jsxImportSource react */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import type { BasicBlockType, Block } from '../contract'
import { formHtml } from '../description'
import { HtmlField } from './HtmlField'
import { ImageField } from './ImageField'
import { BLOCK_LABELS } from './labels'

/** What the form edits: a new block (no id) or an existing one. */
export type Draft = { id?: number; pageId: number; type: BasicBlockType; data: Record<string, unknown>; showFrom: number | null; showUntil: number | null }

export const draftOf = (block: Block): Draft => ({
  id: block.id, pageId: block.pageId, type: block.type as BasicBlockType, showFrom: block.showFrom, showUntil: block.showUntil,
  data: typeof block.data.html === 'string' ? { ...block.data, html: formHtml(block.data.html) } : block.data,
})

/** Epoch milliseconds to and from a `datetime-local` value, in the browser's time zone. */
export const toLocal = (ms: number | null) => {
  if (ms === null) return ''
  const d = new Date(ms)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
export const fromLocal = (value: string) => (value ? new Date(value).getTime() : null)

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}

/** The add and edit form of a basic block, in a sheet. `onSave` answers an error message, or null when saved. */
export function BlockForm({ draft, onClose, onSave }: { draft: Draft | null; onClose: () => void; onSave: (draft: Draft) => Promise<string | null> }) {
  const [value, setValue] = useState<Draft | null>(draft)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setValue(draft); setError('') }, [draft])
  const data = value?.data ?? {}
  const text = (key: string) => (typeof data[key] === 'string' ? data[key] as string : '')
  const set = (key: string, v: unknown) => setValue((d) => d && { ...d, data: { ...d.data, [key]: v } })
  const input = (key: string, label: string, props: Record<string, unknown> = {}, hint?: string) =>
    <Field id={`f-${key}`} label={label} hint={hint}><Input id={`f-${key}`} value={text(key)} onChange={(e) => set(key, e.target.value)} {...props} /></Field>

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!value) return
    setBusy(true)
    const failure = await onSave(value)
    setBusy(false)
    if (failure) setError(failure)
  }

  const fields: Record<BasicBlockType, ReactNode> = {
    image: <>
      <Field id="f-image" label="Gambar" hint="JPG, PNG, WebP, atau GIF, maksimal 2 MB."><ImageField id="f-image" value={text('imageKey')} onChange={(k) => set('imageKey', k)} onError={setError} /></Field>
      {input('title', 'Judul')}
      {input('url', 'Link saat diklik', { placeholder: 'https://', inputMode: 'url' }, 'Kosongkan bila gambar tidak perlu diklik.')}
    </>,
    text: <>
      <Field id="f-html" label="Teks (boleh HTML)" hint="Tanpa tag, teks tampil persis seperti diketik. Skrip, iframe, dan form dibuang saat disimpan.">
        <HtmlField id="f-html" value={text('html')} onChange={(html) => set('html', html)} onError={setError} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {input('color', 'Warna teks', { placeholder: '#1f2a24' })}
        {input('background', 'Warna latar', { placeholder: '#ffffff' })}
      </div>
    </>,
    link: <>
      {input('title', 'Judul')}
      {input('url', 'Alamat link', { placeholder: 'https://', inputMode: 'url' })}
      <Field id="f-thumb" label="Gambar kecil" hint="Opsional. Dengan tata letak Gambar besar, gambar ini tampil lebar."><ImageField id="f-thumb" value={text('thumbnailKey')} onChange={(k) => set('thumbnailKey', k)} onError={setError} /></Field>
      <Field id="f-layout" label="Tata letak">
        <Select value={text('layout') || 'default'} onValueChange={(v) => set('layout', v)}>
          <SelectTrigger id="f-layout" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="default">Biasa</SelectItem><SelectItem value="besar">Gambar besar</SelectItem></SelectContent>
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="f-from" label="Tampil mulai" hint="Kosongkan untuk tampil sekarang.">
          <Input id="f-from" type="datetime-local" value={toLocal(value?.showFrom ?? null)} onChange={(e) => setValue((d) => d && { ...d, showFrom: fromLocal(e.target.value) })} />
        </Field>
        <Field id="f-until" label="Sampai" hint="Kosongkan untuk tampil terus.">
          <Input id="f-until" type="datetime-local" value={toLocal(value?.showUntil ?? null)} onChange={(e) => setValue((d) => d && { ...d, showUntil: fromLocal(e.target.value) })} />
        </Field>
      </div>
    </>,
    video: input('url', 'Link video', { placeholder: 'https://www.youtube.com/watch?v=', inputMode: 'url' }, 'Hanya YouTube atau TikTok.'),
    social: null,
  }

  return <Sheet open={draft !== null} onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
      <form onSubmit={submit} className="flex min-h-full flex-col">
        <SheetHeader>
          <SheetTitle>{value ? `${value.id ? 'Ubah' : 'Tambah'} ${BLOCK_LABELS[value.type].label}` : 'Blok'}</SheetTitle>
          <SheetDescription>{value ? BLOCK_LABELS[value.type].hint : ''}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 px-4">
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          {value && fields[value.type]}
        </div>
        <SheetFooter className="flex-row justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Simpan</Button>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>
}

/** @jsxImportSource react */
// The answer part of the editor, for each of the nine types (SPEC 3).
import { useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ImagePlus, Loader2, Plus, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { LIMITS } from '../../contract'
import { fileIds } from '../../question'
import { LETTERS } from '../question/QuestionView'
import { RichText } from '../question/RichText'
import { failed } from './Ask'
import { useFiles } from './TextArea'
import type { Draft } from './types'
import { uploadFile } from './upload'

type Set = (content: Draft['content']) => void
export const NATIVE_SELECT = 'h-9 shrink-0 rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'
const pick = 'size-5 shrink-0 accent-primary', select = NATIVE_SELECT

export function Fields({ draft: { type, content: c }, set }: { draft: Draft; set: Set }) {
  /** One list of the content, row by row, with its buttons to add and remove. */
  const rows = (path: string, make: unknown, max: number, addLabel: string, row: (value: any, i: number, change: (value: unknown) => void) => ReactNode, removed?: (content: Draft['content'], at: number) => Draft['content']) => {
    const list = c[path] as unknown[]
    return <>{list.map((value, i) => <div key={i} className="flex items-start gap-2">{row(value, i, next => set({ ...c, [path]: list.map((old, n) => n === i ? next : old) }))}
      <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={`Hapus baris ${i + 1}`} onClick={() => { const next = { ...c, [path]: list.filter((_, n) => n !== i) }; set(removed ? removed(next, i) : next) }}><X /></Button></div>)}
      {list.length < max && <Button type="button" variant="outline" size="sm" onClick={() => set({ ...c, [path]: [...list, make] })}><Plus />{addLabel}</Button>}</>
  }
  switch (type) {
    case 'single': return <Block title="Pilihan" hint="Tandai satu jawaban yang benar.">{rows('options', { t: '' }, 6, 'Tambah pilihan', (option, i, change) => <>
      <input type="radio" name="right" className={`${pick} mt-2`} aria-label={`Pilihan ${LETTERS[i]} benar`} checked={option.ok === true} onChange={() => set({ ...c, options: c.options.map((other: { t: string }, n: number) => ({ t: other.t, ...(n === i ? { ok: true } : {}) })) })} />
      <b className="mt-2 w-4 text-sm">{LETTERS[i]}</b><Rich label={`Pilihan ${LETTERS[i]}`} value={option.t} onChange={t => change({ ...option, t })} /></>)}</Block>
    case 'multiple': return <Block title="Pilihan" hint="Tandai semua jawaban yang benar.">{rows('options', { t: '' }, 8, 'Tambah pilihan', (option, i, change) => <>
      <input type="checkbox" className={`${pick} mt-2`} aria-label={`Pilihan ${LETTERS[i]} benar`} checked={option.ok === true} onChange={event => change({ t: option.t, ...(event.target.checked ? { ok: true } : {}) })} />
      <b className="mt-2 w-4 text-sm">{LETTERS[i]}</b><Rich label={`Pilihan ${LETTERS[i]}`} value={option.t} onChange={t => change({ ...option, t })} /></>)}</Block>
    case 'truefalse': return <Block title="Pernyataan">{rows('rows', { t: '', ok: true }, 8, 'Tambah pernyataan', (row, i, change) => <>
      <Rich label={`Pernyataan ${i + 1}`} value={row.t} onChange={t => change({ ...row, t })} /><select className={select} aria-label={`Kunci pernyataan ${i + 1}`} value={row.ok ? '1' : '0'} onChange={event => change({ ...row, ok: event.target.value === '1' })}><option value="1">Benar</option><option value="0">Salah</option></select></>)}</Block>
    case 'match': return <><Block title="Pasangan" hint="Sisi kanan diacak untuk peserta.">{rows('pairs', { l: '', r: '' }, 8, 'Tambah pasangan', (pair, i, change) => <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-lg border p-2 sm:flex-row sm:items-start sm:border-0 sm:p-0">
      <Rich label={`Kiri ${i + 1}`} value={pair.l} onChange={l => change({ ...pair, l })} /><ArrowRight className="mt-2.5 hidden size-4 shrink-0 text-muted-foreground sm:block" /><Rich label={`Kanan ${i + 1}`} value={pair.r} onChange={r => change({ ...pair, r })} /></div>)}</Block>
      <Block title="Pengecoh" hint="Pilihan tambahan di sisi kanan yang tidak punya pasangan. Boleh kosong.">{rows('extra', '', 4, 'Tambah pengecoh', (value, i, change) => <Rich label={`Pengecoh ${i + 1}`} value={value} onChange={change} />)}</Block></>
    case 'order': return <Block title="Item" hint="Tulis dalam urutan yang benar. Diacak untuk peserta.">{rows('items', '', 8, 'Tambah item', (value, i, change) => <><b className="mt-2 w-4 text-sm">{i + 1}</b><Rich label={`Item ${i + 1}`} value={value} onChange={change} /></>)}</Block>
    case 'category': return <><Block title="Kelompok">{rows('groups', '', 5, 'Tambah kelompok', (value, i, change) => <Input className="bg-card" aria-label={`Kelompok ${i + 1}`} maxLength={LIMITS.answer} value={value} onChange={event => change(event.target.value)} />,
      (next, at) => ({ ...next, items: next.items.map((item: { t: string; g: number }) => ({ ...item, g: item.g === at ? -1 : item.g > at ? item.g - 1 : item.g })) }))}</Block>
      <Block title="Item">{rows('items', { t: '', g: -1 }, 12, 'Tambah item', (item, i, change) => <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row"><Rich label={`Item ${i + 1}`} value={item.t} onChange={t => change({ ...item, t })} />
        <select className={`${select} sm:max-w-40`} aria-label={`Kelompok item ${i + 1}`} value={item.g} onChange={event => change({ ...item, g: Number(event.target.value) })}><option value={-1}>Pilih kelompok</option>{c.groups.map((group: string, n: number) => <option key={n} value={n}>{group || `Kelompok ${n + 1}`}</option>)}</select></div>)}</Block></>
    case 'short': return <Block title="Jawaban yang diterima" hint="Huruf besar dan spasi berlebih diabaikan. 1,5 sama dengan 1.5.">{rows('answers', '', 10, 'Tambah jawaban lain', (value, i, change) => <Input className="bg-card" aria-label={`Jawaban ${i + 1}`} maxLength={LIMITS.answer} value={value} onChange={event => change(event.target.value)} />)}</Block>
    case 'blank': return <Block title="Jawaban setiap bagian kosong" hint={c.blanks.length ? 'Pisahkan beberapa jawaban yang diterima dengan garis miring, misalnya Soekarno/Sukarno.' : 'Taruh kursor di dalam pertanyaan, lalu tekan Bagian kosong.'}>{(c.blanks as string[][]).map((answers, i) => <div key={i} className="flex items-center gap-2"><b className="w-4 text-sm">{i + 1}</b>
      <Input className="bg-card" aria-label={`Jawaban bagian ${i + 1}`} value={(answers ?? []).join('/')} onChange={event => set({ ...c, blanks: c.blanks.map((old: string[], n: number) => n === i ? event.target.value.split('/') : old) })} /></div>)}</Block>
    case 'essay': return <Block title="Contoh jawaban atau rubrik" hint="Hanya terlihat oleh pengoreksi."><Textarea className="min-h-28 bg-card" aria-label="Contoh jawaban atau rubrik" maxLength={LIMITS.rubric} value={c.rubric} onChange={event => set({ ...c, rubric: event.target.value })} /></Block>
  }
}
const Block = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => <div role="group" aria-label={title} className="space-y-2"><div className="text-sm font-medium">{title}</div>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}{children}</div>

const IMAGE = /\n?!\[[^\]]*\]\(file:[A-Za-z0-9_-]+\)/g
/** One line of text that may carry an image; the image shows below it instead of its mark. */
function Rich({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [busy, setBusy] = useState(false), picker = useRef<HTMLInputElement>(null), files = useFiles(), ids = fileIds(value), plain = value.replace(IMAGE, ''), latest = useRef(value)
  latest.current = value
  const marks = (list: string[]) => list.map(id => `\n![](file:${id})`).join('')
  async function add(file: File) { setBusy(true); try { const { id } = await uploadFile('image', file); onChange(latest.current + marks([id])) } catch (error) { failed(error) } finally { setBusy(false) } }
  return <div className="min-w-0 flex-1 space-y-1.5"><div className="relative">
    <Input className={files ? 'bg-card pr-10' : 'bg-card'} aria-label={label} maxLength={LIMITS.option - 100} value={plain} onChange={event => onChange(event.target.value + marks(ids))} />
    {files && !ids.length && <Button type="button" variant="ghost" size="icon" className="absolute top-0 right-0 text-muted-foreground" disabled={busy} aria-label={`Gambar untuk ${label.toLowerCase()}`} onClick={() => picker.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <ImagePlus />}</Button>}
    <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void add(file) }} />
  </div>{ids.map(id => <div key={id} className="flex items-end gap-1 [&_img]:my-0 [&_img]:max-h-24"><RichText text={`![](file:${id})`} /><Button type="button" variant="ghost" size="sm" onClick={() => onChange(plain + marks(ids.filter(other => other !== id)))}>Hapus gambar</Button></div>)}</div>
}

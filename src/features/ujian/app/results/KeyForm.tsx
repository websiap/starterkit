/** @jsxImportSource react */
// One question of an exam with its key, and correcting that key once the exam is published (SPEC 7).
import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { LIMITS, TYPE_LABELS, type ExamItem, type ExamPage, type Keyed, type ReviewItem } from '../../contract'
import { NATIVE_SELECT } from '../bank/Fields'
import { LETTERS } from '../question/QuestionView'
import { ReviewList } from '../question/Review'
import { FileUrl, RichText } from '../question/RichText'
import { useWords } from '../words'

export function QuestionSheet({ page, item, start = false, onClose }: { page: ExamPage; item: ExamItem; start?: boolean; onClose: () => void }) {
  const [editing, setEditing] = useState(start), n = page.items.indexOf(item) + 1, fixed = page.exam.status !== 'draft', url = useMemo(() => (id: string) => `/api/ujian/exams/${page.exam.id}/files/${id}`, [page.exam.id])
  const review = { ...item, answer: null, got: null } as unknown as ReviewItem
  return <FileUrl value={url}><Sheet open onOpenChange={open => { if (!open) onClose() }}><SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
    <SheetHeader className="border-b pr-14"><SheetTitle>{editing ? `Koreksi kunci soal ${n}` : `Soal ${n}`}</SheetTitle><SheetDescription>{TYPE_LABELS[item.type]}{item.bank && `, dari ${item.bank}`}</SheetDescription></SheetHeader>
    {editing ? <KeyForm page={page} item={item} onClose={() => start ? onClose() : setEditing(false)} /> : <>
      <div className="min-h-0 flex-1 overflow-y-auto p-4"><ReviewList review={{ items: [review], passages: page.passages }} mode="key" /></div>
      {fixed && <SheetFooter className="flex-row justify-end border-t"><Button variant="outline" onClick={() => setEditing(true)}><KeyRound />Koreksi kunci atau poin</Button></SheetFooter>}</>}
  </SheetContent></Sheet></FileUrl>
}

/** The key as the form holds it: what `correctKey` (question.ts) reads. */
function keyOf({ type, content }: Keyed): unknown {
  switch (type) {
    case 'single': case 'multiple': return content.options.flatMap((option, i) => option.ok ? [i] : [])
    case 'truefalse': return content.rows.map(row => row.ok)
    case 'match': return content.pairs.map(pair => pair.r)
    case 'order': return content.right ?? content.items.map((_, i) => i)
    case 'category': return content.items.map(item => item.g)
    case 'short': return content.answers.join('\n')
    case 'blank': return content.blanks.map(answers => answers.join('\n'))
    case 'essay': return content.rubric
  }
}
const lines = (text: unknown) => String(text).split('\n')
const sent = (type: Keyed['type'], key: unknown) => type === 'short' ? lines(key) : type === 'blank' ? (key as string[]).map(lines) : key

function KeyForm({ page, item, onClose }: { page: ExamPage; item: ExamItem; onClose: () => void }) {
  const first = useMemo(() => keyOf(item), [item]), [key, setKey] = useState<unknown>(first), [points, setPoints] = useState(String(item.points)), [busy, setBusy] = useState(false), [error, setError] = useState(''), who = useWords().participant.toLowerCase()
  const same = JSON.stringify(first) === JSON.stringify(key) && Number(points) === item.points
  async function save() {
    setBusy(true); setError('')
    try {
      const { changed, graded } = await request<{ changed: number; graded: number }>(`/api/ujian/exams/${page.exam.id}/keys/${item.id}`, 'PUT', { key: sent(item.type, key), points: Number(points) })
      toast.success(!graded ? 'Kunci disimpan.' : changed ? `Kunci disimpan. Nilai ${changed} dari ${graded} pengerjaan berubah.` : 'Kunci disimpan. Tidak ada nilai yang berubah.'); onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  return <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={event => { event.preventDefault(); void save() }}>
    <fieldset disabled={busy} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      <p className="rounded-lg bg-muted px-3 py-2 text-sm">Semua jawaban yang sudah dikumpulkan dinilai ulang. Nilai uraian yang sudah diberikan tetap. Soal di bank soal tidak ikut berubah.</p>
      <div className="leading-relaxed"><RichText text={item.body} /></div>
      <div className="space-y-2">{fields(item, key, setKey)}</div>
      <div className="flex items-center gap-3"><Label htmlFor="key-points">Poin</Label><Input id="key-points" inputMode="numeric" maxLength={3} className="w-20 bg-card" value={points} onChange={event => setPoints(event.target.value.replace(/\D/g, ''))} /></div>
      {item.type !== 'essay' && <p className="text-xs text-muted-foreground">Kalau hasil sudah diumumkan, {who} langsung melihat nilai yang baru.</p>}
    </fieldset>
    <SheetFooter className="border-t">{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy || same}>{busy ? 'Menilai ulang…' : 'Simpan dan nilai ulang'}</Button></div></SheetFooter>
  </form>
}

const box = 'flex items-start gap-3 rounded-lg border bg-card p-3'
function fields(item: Keyed, key: unknown, set: (key: unknown) => void): ReactNode {
  const list = key as unknown[], put = (at: number, value: unknown) => set(list.map((old, i) => i === at ? value : old))
  const pick = (label: string, value: string, options: [string, string][], change: (value: string) => void) => <select className={`${NATIVE_SELECT} max-w-[50%]`} aria-label={label} value={value} onChange={event => change(event.target.value)}>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
  const row = (i: number, text: string, control: ReactNode) => <div key={i} className={`${box} items-center justify-between`}><div className="min-w-0 flex-1"><RichText text={text} /></div>{control}</div>
  switch (item.type) {
    case 'single': case 'multiple': return <>{item.type === 'single' && <p className="text-sm text-muted-foreground">Boleh lebih dari satu, kalau soalnya ternyata punya dua jawaban benar.</p>}{item.content.options.map((option, i) =>
      <label key={i} className={`${box} cursor-pointer`}><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={list.includes(i)} onChange={event => set(event.target.checked ? [...list, i].sort() : list.filter(other => other !== i))} /><b className="text-sm leading-6">{LETTERS[i]}</b><span className="min-w-0 flex-1"><RichText text={option.t} /></span></label>)}</>
    case 'truefalse': return item.content.rows.map((statement, i) => row(i, statement.t, pick(`Kunci pernyataan ${i + 1}`, list[i] ? '1' : '0', [['1', 'Benar'], ['0', 'Salah']], value => put(i, value === '1'))))
    case 'match': { const rights = [...new Set([...item.content.pairs.map(pair => pair.r), ...item.content.extra])]; return item.content.pairs.map((pair, i) => row(i, pair.l, pick(`Pasangan ${i + 1}`, String(list[i]), rights.map(right => [right, right]), value => put(i, value)))) }
    case 'category': return item.content.items.map((entry, i) => row(i, entry.t, pick(`Kelompok item ${i + 1}`, String(list[i]), item.content.groups.map((group, n) => [String(n), group]), value => put(i, Number(value)))))
    case 'order': { const move = (from: number, to: number) => { const next = [...list]; [next[from], next[to]] = [next[to], next[from]]; set(next) }; return list.map((place, i) => <div key={String(place)} className={`${box} items-center`}><b className="w-4 text-sm">{i + 1}</b><div className="min-w-0 flex-1"><RichText text={item.content.items[place as number]!} /></div>
      <Button type="button" variant="outline" size="icon" aria-label={`Naikkan item ${i + 1}`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></Button><Button type="button" variant="outline" size="icon" aria-label={`Turunkan item ${i + 1}`} disabled={i === list.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button></div>) }
    case 'short': return <><Label htmlFor="key-text">Jawaban yang diterima, satu per baris</Label><Textarea id="key-text" rows={4} className="bg-card" value={String(key)} onChange={event => set(event.target.value)} /></>
    case 'blank': return list.map((answers, i) => <div key={i} className="space-y-2"><Label htmlFor={`key-blank-${i}`}>Bagian {i + 1}, satu jawaban per baris</Label><Textarea id={`key-blank-${i}`} rows={2} className="bg-card" value={String(answers)} onChange={event => put(i, event.target.value)} /></div>)
    case 'essay': return <><Label htmlFor="key-text">Contoh jawaban atau rubrik</Label><Textarea id="key-text" rows={6} className="bg-card" maxLength={LIMITS.rubric} value={String(key)} onChange={event => set(event.target.value)} /></>
  }
}

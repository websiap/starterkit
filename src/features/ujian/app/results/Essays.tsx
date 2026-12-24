/** @jsxImportSource react */
// Grading essays question by question (SPEC 10). Names are hidden until asked for; every grade is saved as soon as it is given.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft, ChevronRight, Loader2, Sparkles, TriangleAlert } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { EmptyState } from '@/ui/page'
import { queryClient, send } from '@/ui/shared'
import { LIMITS, type EssayAnswer, type EssayPage, type ResultsPage, type Suggestion } from '../../contract'
import { useAi } from '../bank/Write'
import { number } from '../question/Review'
import { FileUrl, RichText } from '../question/RichText'

export function Essays({ exam, essays, id, onOpen, onClose }: { exam: number; essays: ResultsPage['essays']; id: number; onOpen: (id: number) => void; onClose: () => void }) {
  const base = `/api/ujian/exams/${exam}`, url = useMemo(() => (file: string) => `${base}/files/${file}`, [base]), at = essays.findIndex(item => item.id === id), step = (by: number, label: string, Icon: typeof ChevronLeft) => { const to = essays[at + by]; return <Button variant="outline" size="icon" aria-label={label} disabled={!to} onClick={() => to && onOpen(to.id)}><Icon /></Button> }
  // Grades are sent without telling every list on the page, which would read all attempts again for each one; so once at the end.
  const { data, error } = useQuery<EssayPage>({ queryKey: [`${base}/essays/${id}`], gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false })
  return <FileUrl value={url}><Sheet open onOpenChange={open => { if (!open) { onClose(); void queryClient.invalidateQueries() } }}><SheetContent className="w-full gap-0 p-0 sm:max-w-none lg:max-w-6xl">
    <SheetHeader className="flex-row items-center gap-2 border-b pr-14"><div className="mr-auto min-w-0"><SheetTitle>Koreksi uraian</SheetTitle><SheetDescription>Soal {essays[at]?.n}, paling tinggi {essays[at]?.points} poin</SheetDescription></div>{essays.length > 1 && <>{step(-1, 'Uraian sebelumnya', ChevronLeft)}{step(1, 'Uraian berikutnya', ChevronRight)}</>}</SheetHeader>
    <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">{data ? <Question key={id} page={data} path={`${base}/essays/${id}`} /> : error ? <EmptyState title="Jawaban tidak bisa dimuat." description={error.message} /> : <Skeleton className="h-64" />}</div>
  </SheetContent></Sheet></FileUrl>
}

type Saving = 'busy' | 'saved' | { error: string }
function Question({ page, path }: { page: EssayPage; path: string }) {
  const [names, setNames] = useState(false), [all, setAll] = useState(() => page.answers.every(answer => answer.points !== null)), [given, setGiven] = useState(() => new Map(page.answers.map(answer => [answer.attempt, answer.points])))
  // What waited when the page opened stays in the list after it is graded, so nothing jumps away under the hand.
  const [open] = useState(() => new Set(page.answers.filter(answer => answer.points === null).map(answer => answer.attempt)))
  const list = all ? page.answers : page.answers.filter(answer => open.has(answer.attempt)), left = [...given.values()].filter(points => points === null).length
  const ai = useAi(), [hints, setHints] = useState<Map<number, Suggestion>>(new Map()), [asking, setAsking] = useState(false), [problem, setProblem] = useState('')
  const next = page.answers.filter(answer => given.get(answer.attempt) === null && !hints.has(answer.attempt)).slice(0, LIMITS.aiAnswers).map(answer => answer.attempt)
  // `send`, not `request`: that would read every list of the page again.
  async function suggest(attempts: number[]) {
    setAsking(true); setProblem('')
    try {
      const response = await send(`${path}/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attempts }) }), body = await response.json<{ suggestions?: Suggestion[]; error?: string }>().catch(() => null)
      if (!response.ok || !body?.suggestions) throw new Error(body?.error)
      const { suggestions } = body
      setHints(old => new Map([...old, ...suggestions.map(item => [item.attempt, item] as const)]))
    } catch (reason) { setProblem(reason instanceof Error && reason.message ? reason.message : 'AI tidak menjawab. Coba lagi, atau isi sendiri.') } finally { setAsking(false) }
  }
  return <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
    <section className="space-y-4 lg:sticky lg:top-0" aria-label="Soal">{page.passage && <details className="rounded-xl border bg-card p-4"><summary className="cursor-pointer font-medium">Bacaan</summary><div className="mt-3 leading-relaxed"><RichText text={page.passage} /></div></details>}
      <div className="leading-relaxed"><RichText text={page.body} /></div>
      {page.rubric ? <div className="space-y-1 rounded-lg border border-success bg-success/8 p-3 text-sm"><h3 className="font-medium">Contoh jawaban atau rubrik</h3><p className="whitespace-pre-wrap break-words">{page.rubric}</p></div> : <p className="text-sm text-muted-foreground">Soal ini belum punya rubrik.</p>}</section>
    <section className="space-y-4" aria-label="Jawaban"><div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-sm"><p className="font-medium" role="status">{left ? `${left} dari ${page.answers.length} belum dinilai` : `Semua ${page.answers.length} jawaban sudah dinilai`}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-2"><label className="flex items-center gap-2"><Switch checked={names} onCheckedChange={setNames} />Tampilkan nama</label><label className="flex items-center gap-2"><Switch checked={all} onCheckedChange={setAll} />Termasuk yang sudah dinilai</label></div></div>
      {ai && (next.length > 0 || asking || problem) && <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted p-3 text-sm"><Button variant="outline" size="sm" disabled={asking || !next.length} onClick={() => void suggest(next)}>{asking ? <Loader2 className="animate-spin" /> : <Sparkles />}{asking ? 'Menunggu saran…' : `Sarankan nilai untuk ${next.length} jawaban`}</Button><span className="min-w-48 flex-1 text-muted-foreground">Saran AI hanya mengisi kolomnya. Nilai baru tersimpan setelah kamu menekan Pakai.</span>{problem && <p role="alert" className="w-full text-destructive">{problem}</p>}</div>}
      {!list.length ? <EmptyState title="Tidak ada yang menunggu." description="Nyalakan Termasuk yang sudah dinilai untuk melihat atau mengubah nilainya." /> : <ol className="space-y-3">{list.map(answer => <Answer key={answer.attempt} answer={answer} label={names ? [answer.name, answer.group].filter(Boolean).join(', ') : `Jawaban ${page.answers.indexOf(answer) + 1}`} max={page.points} path={path} hint={hints.get(answer.attempt)} onAsk={ai && given.get(answer.attempt) === null && !hints.has(answer.attempt) && !asking ? () => void suggest([answer.attempt]) : undefined} onSaved={points => setGiven(old => new Map(old).set(answer.attempt, points))} />)}</ol>}
      {page.empty > 0 && <p className="text-sm text-muted-foreground">{page.empty} orang mengosongkan soal ini dan otomatis mendapat 0.</p>}</section>
  </div>
}

const show = (points: number | null) => points === null ? '' : number(points)
function Answer({ answer, label, max, path, hint, onAsk, onSaved }: { hint?: Suggestion; onAsk?: () => void; answer: EssayAnswer; label: string; max: number; path: string; onSaved: (points: number | null) => void }) {
  const [text, setText] = useState(show(answer.points)), [saving, setSaving] = useState<Saving | null>(answer.points === null ? null : 'saved'), saved = useRef(answer.points), mounted = useRef(true), field = useRef<HTMLInputElement>(null)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  // A suggestion stands in the field but is not a grade: leaving the field does not save it, only "Pakai", Enter, or typing does.
  const [offered, setOffered] = useState(false)
  useEffect(() => { if (hint && saved.current === null && !text) { setText(show(hint.points)); setSaving(null); setOffered(true) } }, [hint])
  async function save(typed: string) {
    setOffered(false)
    const points = typed.trim() === '' ? null : Number(typed.trim().replace(',', '.'))
    if (points === saved.current) { setSaving(points === null ? null : 'saved'); return true }
    if (points !== null && !(points >= 0 && points <= max)) { setSaving({ error: `Nilai harus antara 0 dan ${max}.` }); return false }
    setSaving('busy')
    try {
      const response = await send(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grades: [{ attempt: answer.attempt, points }] }) })
      if (!response.ok) throw new Error((await response.json<{ error?: string }>().catch(() => null))?.error ?? 'Belum tersimpan. Coba lagi.')
      saved.current = points
      if (mounted.current) setSaving(points === null ? null : 'saved')
      onSaved(points)
      return true
    } catch (reason) { setSaving({ error: reason instanceof Error ? reason.message : 'Belum tersimpan. Coba lagi.' }); return false }
  }
  const quick = (points: number) => { setText(show(points)); void save(String(points)) }, half = Math.round(max * 2) / 4
  const next = () => { const fields = [...document.querySelectorAll<HTMLInputElement>('[data-essay-points]')]; fields[fields.indexOf(field.current!) + 1]?.focus() }
  return <li className="space-y-3 rounded-xl border bg-card p-4"><p className="text-sm font-medium text-muted-foreground">{label}</p><p className="whitespace-pre-wrap break-words">{answer.text}</p>
    <form noValidate className="flex flex-wrap items-center gap-2 border-t pt-3" onSubmit={event => { event.preventDefault(); void save(text).then(ok => { if (ok) next() }) }}>
      <Input ref={field} data-essay-points className="w-20" inputMode="decimal" maxLength={6} placeholder="Nilai" aria-label={`Nilai untuk ${label}`} aria-invalid={typeof saving === 'object' && saving !== null} value={text} onChange={event => { setText(event.target.value.replace(/[^\d.,]/g, '')); setSaving(null); setOffered(false) }} onBlur={() => { if (!offered) void save(text) }} />
      <span className="text-sm text-muted-foreground">dari {max}</span>{[...new Set([0, half, max])].map(points => <Button key={points} type="button" variant="outline" size="sm" className="min-w-9 tabular-nums" aria-label={`Beri nilai ${show(points)}`} onClick={() => quick(points)}>{show(points)}</Button>)}
      {offered && <Button type="submit" size="sm"><Check />Pakai {text}</Button>}{onAsk && !text && <Button type="button" variant="ghost" size="sm" onClick={onAsk}><Sparkles />Sarankan</Button>}
      <span className="flex items-center gap-1 text-sm" role="status">{saving === 'busy' ? <Loader2 className="size-4 animate-spin" aria-label="Menyimpan" /> : saving === 'saved' ? <span className="flex items-center gap-1 text-success"><Check className="size-4" />Tersimpan</span> : saving && <span className="flex items-center gap-1 text-destructive"><TriangleAlert className="size-4 shrink-0" />{saving.error}</span>}</span></form>
    {hint && <p className="flex items-start gap-1.5 text-sm text-muted-foreground"><Sparkles className="mt-0.5 size-4 shrink-0" /><span className="min-w-0 break-words">Saran AI: {show(hint.points)}{hint.reason && `. ${hint.reason}`}</span></p>}</li>
}

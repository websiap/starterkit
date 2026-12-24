/** @jsxImportSource react */
// One question as a participant sees and answers it: the exam page and the editor's preview draw the same thing.
// Answers are in the places shown here (paper.ts turns them into the question's own places on the server).
import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { LIMITS, type ShownQuestion } from '../../contract'
import { BriefText, RichText } from './RichText'

export const LETTERS = 'ABCDEFGH'
type Shown<T extends ShownQuestion['type']> = Extract<ShownQuestion, { type: T }>
type Rows = Record<string, unknown>
const rowsOf = (answer: unknown): Rows => answer && typeof answer === 'object' && !Array.isArray(answer) ? answer as Rows : {}
const listOf = (answer: unknown): number[] => Array.isArray(answer) ? answer as number[] : []

export function isAnswered(answer: unknown): boolean {
  if (answer === undefined || answer === null) return false
  if (typeof answer === 'string') return answer.trim() !== ''
  if (Array.isArray(answer)) return answer.length > 0
  return typeof answer !== 'object' || Object.values(answer).some(value => value !== '' && value !== null && value !== undefined)
}

export function QuestionView({ question, answer, onChange, disabled = false, essayMax = LIMITS.essay }: { essayMax?: number; question: ShownQuestion; answer: unknown; onChange: (answer: unknown) => void; disabled?: boolean }) {
  const blank = question.type !== 'blank' ? undefined : (n: number) => <Input className="mx-1 my-1 inline-block h-11 w-40 max-w-full bg-card align-middle text-base md:text-base" aria-label={`Bagian kosong ${n}`} maxLength={LIMITS.answer} disabled={disabled}
    value={String(rowsOf(answer)[n] ?? '')} onChange={event => onChange({ ...rowsOf(answer), [n]: event.target.value })} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
  return <div className="space-y-4">
    <div className="leading-relaxed"><RichText text={question.body} blank={blank} /></div>
    <fieldset disabled={disabled} className="min-w-0"><legend className="sr-only">Jawaban</legend>{area(question, answer, onChange, essayMax)}</fieldset>
  </div>
}

function area(question: ShownQuestion, answer: unknown, set: (answer: unknown) => void, essayMax: number): ReactNode {
  switch (question.type) {
    case 'single': return <div role="radiogroup" aria-label="Pilihan jawaban" className="space-y-2">{question.options.map((option, i) =>
      <Choice key={i} on={answer === i} role="radio" onClick={() => set(i)} label={LETTERS[i]!}><RichText text={option} /></Choice>)}</div>
    case 'multiple': { const picks = listOf(answer); return <div role="group" aria-label="Pilihan jawaban" className="space-y-2">
      <p className="text-sm text-muted-foreground">Boleh lebih dari satu jawaban.</p>
      {question.options.map((option, i) => <Choice key={i} on={picks.includes(i)} role="checkbox" label={LETTERS[i]!} onClick={() => set(picks.includes(i) ? picks.filter(pick => pick !== i) : [...picks, i].sort((a, b) => a - b))}><RichText text={option} /></Choice>)}</div> }
    case 'truefalse': { const rows = rowsOf(answer); return <div className="divide-y rounded-lg border bg-card">{question.rows.map((row, i) =>
      <div key={i} className="flex flex-wrap items-center justify-between gap-2 p-3"><div className="min-w-40 flex-1"><RichText text={row} /></div>
        <Pills label={`Pernyataan ${i + 1}`} options={['Benar', 'Salah']} value={rows[i] === true ? 0 : rows[i] === false ? 1 : -1} onChange={at => set({ ...rows, [i]: at === 0 })} /></div>)}</div> }
    case 'match': return <Match question={question} answer={answer} set={set} />
    case 'order': return <Order question={question} answer={answer} set={set} />
    case 'category': { const rows = rowsOf(answer); return <div className="divide-y rounded-lg border bg-card">{question.items.map((item, i) =>
      <div key={i} className="space-y-2 p-3"><RichText text={item} /><Pills label={`Kelompok untuk item ${i + 1}`} options={question.groups} value={typeof rows[i] === 'number' ? rows[i] : -1} onChange={at => set({ ...rows, [i]: at })} /></div>)}</div> }
    case 'short': return <Input className="h-11 bg-card text-base md:text-base" placeholder="Tulis jawaban singkat" aria-label="Jawaban" maxLength={LIMITS.answer} value={typeof answer === 'string' ? answer : ''} onChange={event => set(event.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    case 'essay': return <Textarea className="min-h-48 bg-card text-base md:text-base" placeholder="Tulis jawabanmu" aria-label="Jawaban" maxLength={essayMax} value={typeof answer === 'string' ? answer : ''} onChange={event => set(event.target.value)} spellCheck={false} />
    case 'blank': return null
  }
}

function Choice({ on, role, label, onClick, children }: { on: boolean; role: 'radio' | 'checkbox'; label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" role={role} aria-checked={on} onClick={onClick}
    className={cn('flex min-h-12 w-full items-start gap-3 rounded-lg border p-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', on ? 'border-primary bg-primary/8 ring-1 ring-primary' : 'bg-card hover:bg-accent/50')}>
    <span aria-hidden="true" className={cn('flex size-6 shrink-0 items-center justify-center border text-xs font-semibold', role === 'radio' ? 'rounded-full' : 'rounded', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}>{on && role === 'checkbox' ? <Check className="size-4" /> : label}</span>
    <span className="min-w-0 flex-1">{children}</span>
  </button>
}
function Pills({ label, options, value, onChange }: { label: string; options: string[]; value: number; onChange: (at: number) => void }) {
  return <span role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">{options.map((option, i) =>
    <Button key={i} type="button" role="radio" aria-checked={value === i} variant={value === i ? 'default' : 'outline'} className="h-auto min-h-11 max-w-full whitespace-normal" onClick={() => onChange(i)}><BriefText text={option} /></Button>)}</span>
}

/** The right-hand side is a list to choose from. A formula or picture cannot show inside a `<select>`, so then it gets letters. */
function Match({ question, answer, set }: { question: Shown<'match'>; answer: unknown; set: (answer: unknown) => void }) {
  const rows = rowsOf(answer), drawn = question.rights.some(right => /\$|!\[|\*/.test(right)), letters = 'ABCDEFGHIJKL'
  return <div className="space-y-2">
    {drawn && <ul className="grid gap-2 rounded-lg border bg-card p-3 sm:grid-cols-2">{question.rights.map((right, i) => <li key={right} className="flex gap-2"><b>{letters[i]}.</b><RichText text={right} /></li>)}</ul>}
    {question.lefts.map((left, i) => <label key={i} className="grid items-center gap-2 rounded-lg border bg-card p-3 sm:grid-cols-2"><RichText text={left} />
      <select className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" value={String(rows[i] ?? '')}
        onChange={event => { const { [i]: _, ...others } = rows; set(event.target.value ? { ...others, [i]: event.target.value } : others) }}>
        <option value="">Pilih pasangan…</option>{question.rights.map((right, n) => <option key={right} value={right}>{drawn ? letters[n] : right}</option>)}
      </select></label>)}
  </div>
}

/** Until something is moved or confirmed the question is not answered: the order shown is only a shuffled one. */
function Order({ question, answer, set }: { question: Shown<'order'>; answer: unknown; set: (answer: unknown) => void }) {
  const given = listOf(answer), now = given.length === question.items.length ? given : question.items.map((_, i) => i)
  const [dragged, setDragged] = useState<number | null>(null)
  const move = (from: number, to: number) => { if (to < 0 || to >= now.length || from === to) return; const list = [...now]; list.splice(to, 0, ...list.splice(from, 1)); set(list) }
  return <div className="space-y-2">
    <ol className="space-y-2">{now.map((item, at) => <li key={item} draggable onDragStart={() => setDragged(at)} onDragEnd={() => setDragged(null)} onDragOver={event => { if (dragged !== null) event.preventDefault() }}
      onDrop={event => { event.preventDefault(); if (dragged !== null) move(dragged, at); setDragged(null) }} className={cn('flex items-center gap-2 rounded-lg border bg-card p-2 pl-3', dragged === at && 'opacity-50')}>
      <b className="w-5 shrink-0 text-muted-foreground">{at + 1}</b><span className="min-w-0 flex-1"><RichText text={question.items[item]!} /></span>
      <Button type="button" variant="outline" className="size-11 shrink-0" aria-label={`Naikkan item ${at + 1}`} disabled={at === 0} onClick={() => move(at, at - 1)}><ArrowUp /></Button>
      <Button type="button" variant="outline" className="size-11 shrink-0" aria-label={`Turunkan item ${at + 1}`} disabled={at === now.length - 1} onClick={() => move(at, at + 1)}><ArrowDown /></Button>
    </li>)}</ol>
    {!given.length && <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span>Belum dijawab. Pindahkan item, atau</span><Button type="button" variant="outline" className="h-10" onClick={() => set(now)}>Urutan ini sudah benar</Button></div>}
  </div>
}

/** @jsxImportSource react */
// One form field per registration question, for checkout (site/), the organizer's answer editor, and the question
// sheet's preview. Follow-ups appear once their parent's answer calls for them. site.css scans this file too.
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { CHECKED, isVisible, type AnswerValue, type Answers, type Question } from '../answers'

/** The questions that show now, in order. Staff also see those hidden at checkout. */
export function QuestionFields({ questions, answers, onChange, idPrefix, staff = false }: {
  questions: Question[]; answers: Answers; onChange: (answers: Answers) => void; idPrefix: string; staff?: boolean
}) {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const shown = questions.filter((q) => (staff || !q.hidden_at_checkout) && isVisible(q, byId, answers))
  return <>{shown.map((q) => <QuestionField key={q.id} question={q} id={`${idPrefix}-q${q.id}`} value={answers[String(q.id)]} staff={staff}
    onChange={(value) => onChange({ ...answers, [String(q.id)]: value })} />)}</>
}

export function QuestionField({ question: q, id, value, onChange, staff = false }: { question: Question; id: string; value: AnswerValue | undefined; onChange: (value: AnswerValue) => void; staff?: boolean }) {
  const text = typeof value === 'string' ? value : ''
  const list = Array.isArray(value) ? value : []
  const required = q.required && !staff
  const label = <>{q.title}{q.required && <span className="text-destructive" aria-hidden> *</span>}{q.hidden_at_checkout && <span className="font-normal text-muted-foreground"> (hanya panitia)</span>}</>
  const hint = q.description && <p id={`${id}-hint`} className="text-sm text-muted-foreground">{q.description}</p>
  const described = q.description ? `${id}-hint` : undefined

  if (q.type === 'checkbox') return <div className="space-y-1 sm:col-span-full">
    <label className="flex items-start gap-2 text-sm"><Checkbox id={id} checked={text === CHECKED} aria-describedby={described} onCheckedChange={(v) => onChange(v === true ? CHECKED : '')} className="mt-0.5" /><span className="font-medium">{label}</span></label>
    {hint}
  </div>
  if (q.type === 'radio' || q.type === 'multi_select') return <fieldset className="space-y-2 sm:col-span-full" aria-describedby={described}>
    <legend className="text-sm font-medium">{label}</legend>{hint}
    <div className="space-y-1.5">{q.options.map((option) => q.type === 'radio'
      ? <label key={option} className="flex items-center gap-2 text-sm"><input type="radio" name={id} required={required} checked={text === option} onChange={() => onChange(option)} className="size-4 accent-primary" />{option}</label>
      : <label key={option} className="flex items-center gap-2 text-sm"><Checkbox checked={list.includes(option)} onCheckedChange={(v) => onChange(v === true ? [...list, option] : list.filter((x) => x !== option))} />{option}</label>)}</div>
  </fieldset>

  return <div className={cn('space-y-2', (q.type === 'textarea' || q.type === 'address') && 'sm:col-span-full')}>
    <Label htmlFor={id}>{label}</Label>
    {q.type === 'select'
      ? <Select value={text} onValueChange={onChange}><SelectTrigger id={id} className="w-full" aria-describedby={described}><SelectValue placeholder="Pilih…" /></SelectTrigger>
        <SelectContent>{q.options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select>
      : q.type === 'textarea' || q.type === 'address'
        ? <Textarea id={id} rows={3} required={required} maxLength={2000} aria-describedby={described} value={text} onChange={(e) => onChange(e.target.value)} />
        : <Input id={id} required={required} aria-describedby={described} value={text} onChange={(e) => onChange(e.target.value)}
          {...q.type === 'date' ? { type: 'date' } : q.type === 'phone' ? { type: 'tel', inputMode: 'tel' as const, maxLength: 20 } : { maxLength: 500 }} />}
    {hint}
  </div>
}

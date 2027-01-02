/** @jsxImportSource react */
// “Sebelum disimpan” (SPEC §7.6): what the change does, by entry title, and a question for each value it cannot carry
// over. Nothing is written until the owner confirms.
import { useState } from 'react'
import { fieldAt, fieldPath, type Definition, type Field } from '@/features/cms/content-types/contract'
import type { PlanRow, TypeAnswers, TypePlan, TypeQuestion } from '@/features/cms/content-types/form'
import { FieldControl } from '@/features/cms/admin/entries/FieldControl'
import { dataValue, type Value } from '@/features/cms/admin/entries/values'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'

const WHICH = { draft: 'draf', published: 'yang terbit', both: '' }

function Rows({ rows, more }: { rows: PlanRow[]; more?: number }) {
  return <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto rounded-md border p-2 text-xs" tabIndex={0}>
    {rows.map((row, index) => <li key={index} className="break-words">
      <span className="font-medium">{row.title}</span>{row.which && <span className="text-muted-foreground"> ({WHICH[row.which]})</span>}
      {': '}{row.from || <span className="text-muted-foreground">kosong</span>}{row.to ? ` → ${row.to}` : ''}
    </li>)}
    {!!more && <li className="text-muted-foreground">…dan {more.toLocaleString('id-ID')} lainnya.</li>}
  </ul>
}

const keyOf = (question: TypeQuestion) => `${question.entry} ${question.which} ${question.field}`

/** The answers in the shape the save expects. */
function answersOf(definition: Definition, questions: TypeQuestion[], given: Record<string, Value>): TypeAnswers {
  const answers: TypeAnswers = {}
  for (const question of questions) {
    const value = given[keyOf(question)]
    if (value === undefined) continue
    const versions = answers[question.entry] ??= {}
    // A number is typed as text and sent as a number.
    ;(versions[question.which] ??= {})[question.field] = dataValue(fieldAt(definition, fieldPath(question.field))!, value) ?? ''
  }
  return answers
}

function Question({ question, field, value, onChange }: { question: TypeQuestion; field: Field; value: Value | undefined; onChange: (value: Value | undefined) => void }) {
  const skipped = value === ''
  const which = WHICH[question.which]
  return <li className="space-y-2 rounded-md border p-3">
    <p className="text-sm"><span className="font-medium">{question.title}</span>{which && <span className="text-muted-foreground"> ({which})</span>}
      {question.raw && <>: sekarang {question.raw}</>}</p>
    <p className="text-sm text-muted-foreground">{question.problem}</p>
    {/* Each question has its own control ids: the same field can be asked about for many entries. */}
    {!skipped && <FieldControl field={{ ...field, name: `answer-${question.entry}-${question.which}-${question.field}` }} value={value ?? null} disabled={false}
      onChange={next => onChange(next === null || next === '' ? undefined : next)} />}
    {!field.required && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={skipped} onChange={event => onChange(event.target.checked ? '' : undefined)} />
      Kosongkan saja
    </label>}
  </li>
}

type Props = {
  plan: TypePlan
  definition: Definition
  busy: boolean
  onClose: () => void
  onSave: (values: TypeAnswers) => void
}

export function SaveDialog({ plan, definition, busy, onClose, onSave }: Props) {
  const [given, setGiven] = useState<Record<string, Value>>({})
  const blocked = plan.blocked.length > 0
  const open = plan.questions.filter(question => given[keyOf(question)] === undefined).length
  const answer = (question: TypeQuestion, value: Value | undefined) => setGiven(current => {
    const { [keyOf(question)]: _, ...rest } = current
    return value === undefined ? rest : { ...rest, [keyOf(question)]: value }
  })

  return <Dialog open onOpenChange={value => { if (!value && !busy) onClose() }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{blocked ? 'Belum bisa disimpan' : plan.isNew ? `Buat jenis konten “${definition.label}”?` : 'Sebelum disimpan'}</DialogTitle>
        <DialogDescription>{blocked ? 'Belum ada yang diubah.' : 'Belum ada yang diubah sampai Anda menyetujuinya.'}</DialogDescription>
      </DialogHeader>
      <ul className="list-disc space-y-2 pl-5 text-sm">
        {(blocked ? plan.blocked.map(text => ({ text, rows: undefined })) : plan.lines).map((line, index) => <li key={index}>
          {line.text}
          {line.rows && <Rows rows={line.rows} more={'more' in line ? line.more : undefined} />}
        </li>)}
      </ul>
      {!blocked && plan.questions.length > 0 && <section aria-labelledby="questions-title" className="space-y-2">
        <h3 id="questions-title" className="font-semibold">Perlu jawaban Anda</h3>
        <p className="text-sm text-muted-foreground">Nilai ini tidak bisa dipindahkan otomatis. {open ? `${open} belum dijawab.` : 'Semua sudah dijawab.'}</p>
        <ul className="space-y-2">
          {plan.questions.map(question => {
            const field = fieldAt(definition, fieldPath(question.field))!
            return <Question key={keyOf(question)} question={question} field={field}
              value={given[keyOf(question)]} onChange={value => answer(question, value)} />
          })}
        </ul>
      </section>}
      <DialogFooter>
        {blocked ? <Button type="button" onClick={onClose}>Kembali</Button> : <>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="button" disabled={busy || open > 0} onClick={() => onSave(answersOf(definition, plan.questions, given))}>
            {busy ? 'Menyimpan…' : plan.isNew ? 'Buat jenis konten' : 'Simpan perubahan'}
          </Button>
        </>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

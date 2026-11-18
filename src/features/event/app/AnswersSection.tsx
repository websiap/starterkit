/** @jsxImportSource react */
// Registration answers in the order and attendee sheets, and the dialog where staff change them (questions hidden at
// checkout included). Rendered inside the sheet, so the dialog does not close it.
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { request } from '@/ui/shared'
import { appliesTo, parseStored, type Answers, type Question } from '../answers'
import type { AnswerView } from '../contract'
import { errorMessage, useCanManage } from './format'
import { QuestionFields } from './QuestionField'

export type AnswerScope = { kind: 'order'; orderId: number; ticketIds: number[] } | { kind: 'attendee'; attendeeId: number; ticketId: number }

export function AnswersSection({ eventId, answers, scope, compact = false }: { eventId: number; answers: AnswerView[]; scope: AnswerScope; compact?: boolean }) {
  const canManage = useCanManage()
  const { data: questions } = useQuery<Question[]>({ queryKey: [`/api/acara/${eventId}/pertanyaan`] })
  const [editing, setEditing] = useState(false)
  const scoped = (questions ?? []).filter((q) => scope.kind === 'order' ? q.applies_to === 'order' && appliesTo(q, scope.ticketIds) : q.applies_to === 'attendee' && appliesTo(q, [scope.ticketId]))
  if (answers.length === 0 && scoped.length === 0) return null

  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      {!compact && <h3 className="text-sm font-semibold">Jawaban pendaftaran</h3>}
      {canManage && scoped.length > 0 && <Button type="button" size="sm" variant="ghost" className={compact ? 'ml-auto' : ''} onClick={() => setEditing(true)}><Pencil />Ubah jawaban</Button>}
    </div>
    {answers.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada jawaban.</p>
      : <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">{answers.map((a) => <div key={a.question_id}>
        <dt className="text-muted-foreground">{a.title}{a.hidden_at_checkout ? ' (panitia)' : ''}</dt><dd className="whitespace-pre-line">{a.value}</dd>
      </div>)}</dl>}
    {editing && <EditDialog eventId={eventId} scope={scope} questions={scoped} answers={answers} onClose={() => setEditing(false)} />}
  </div>
}

function EditDialog({ eventId, scope, questions, answers, onClose }: { eventId: number; scope: AnswerScope; questions: Question[]; answers: AnswerView[]; onClose: () => void }) {
  const [values, setValues] = useState<Answers>(() => Object.fromEntries(answers.flatMap((a) => {
    const q = questions.find((x) => x.id === a.question_id)
    return q ? [[String(q.id), parseStored(q, a.raw)]] : []
  })))
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const url = scope.kind === 'order' ? `/api/admin/acara/${eventId}/pesanan/${scope.orderId}/jawaban` : `/api/admin/acara/${eventId}/peserta/${scope.attendeeId}/jawaban`
      await request(url, 'PUT', { answers: values })
      toast.success('Jawaban disimpan.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto">
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>Ubah jawaban</DialogTitle><DialogDescription>Termasuk pertanyaan yang hanya diisi panitia. Syarat wajib tidak berlaku di sini.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2"><QuestionFields questions={questions} answers={values} onChange={setValues} idPrefix="edit" staff /></div>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

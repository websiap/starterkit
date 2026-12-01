/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { LMS_LIMITS, type CourseState } from '../contract'
import { Button } from '@/ui/components/button'
import { Textarea } from '@/ui/components/textarea'
import { AutoNext } from './AutoNext'
import { api, loginHref, ProgressBar, SignedOut, useCourseState, type IslandData } from './island'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The player's box: go on to the next lesson by itself, join the course, mark the lesson complete (also when the video
 * ends), see progress, and keep a private note.
 */
export function LessonBox({ data }: { data: IslandData }) {
  const [state, setState] = useCourseState(data.course.id)
  const [busy, setBusy] = useState(false)
  const lessonId = data.lesson!.id

  async function run(action: () => Promise<CourseState>, success?: string) {
    if (busy) return
    setBusy(true)
    try {
      setState(await action())
      if (success) toast.success(success)
    } catch (error) {
      if (error instanceof SignedOut) location.href = loginHref()
      else toast.error(message(error))
    } finally { setBusy(false) }
  }

  // Watching to the end counts as done, for an enrolled member (signed out or not enrolled: nothing to record).
  function ended() {
    if (typeof state === 'object' && state.enrolled && !state.completed.includes(lessonId))
      void run(() => api(`/api/lms/lessons/${lessonId}/completion`, 'PUT', { done: true }), 'Pelajaran ditandai selesai.')
  }

  return <div className="space-y-3">
    <AutoNext next={data.next} onEnded={ended} />
    {member()}
  </div>

  function member() {
    if (state === undefined) return <div className="h-14 animate-pulse rounded-lg bg-muted" aria-label="Memuat" />
    if (state === 'signed-out') return <div className="rounded-lg border bg-card p-4 text-sm">
      <a className="font-medium text-primary underline-offset-2 hover:underline" href={loginHref()}>Masuk</a> dan ikuti kursus ini untuk menandai pelajaran selesai dan menulis catatan.
    </div>
    if (!state.enrolled) return <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm">Ikuti kursus ini untuk menandai pelajaran selesai dan menulis catatan.</p>
      <Button disabled={busy} onClick={() => run(() => api(`/api/lms/courses/${data.course.id}/enrollment`, 'POST'), 'Anda mengikuti kursus ini.')}>{busy ? 'Memproses…' : 'Ikuti kursus'}</Button>
    </div>

    const done = state.completed.includes(lessonId)
    const toggle = () => run(() => api(`/api/lms/lessons/${lessonId}/completion`, 'PUT', { done: !done }))
    return <div className="space-y-4 rounded-lg border bg-card p-4">
      <ProgressBar done={state.completed.length} total={data.lessons.length} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={done ? 'outline' : 'default'} disabled={busy} onClick={toggle} aria-pressed={done}>
          {done ? '✓ Sudah selesai' : 'Tandai selesai'}
        </Button>
        {done && data.next && <Button asChild variant="secondary"><a href={data.next}>Pelajaran berikutnya →</a></Button>}
      </div>
      <NoteBox lessonId={lessonId} />
    </div>
  }
}

/** A private note on the lesson, saved with the button (or Ctrl/⌘+Enter). */
function NoteBox({ lessonId }: { lessonId: number }) {
  const [note, setNote] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api<{ note: string }>(`/api/lms/lessons/${lessonId}/note`).then((result) => { setNote(result.note); setSaved(result.note) }).catch((error) => toast.error(message(error)))
  }, [lessonId])

  async function save() {
    if (busy || note === null) return
    setBusy(true)
    try {
      const result = await api<{ note: string }>(`/api/lms/lessons/${lessonId}/note`, 'PUT', { note })
      setNote(result.note); setSaved(result.note)
      toast.success(result.note ? 'Catatan tersimpan.' : 'Catatan dihapus.')
    } catch (error) {
      if (error instanceof SignedOut) location.href = loginHref()
      else toast.error(message(error))
    } finally { setBusy(false) }
  }

  const dirty = note !== null && note.trim() !== saved
  return <div className="space-y-2">
    <label htmlFor="lms-note" className="text-sm font-medium">Catatan saya <span className="font-normal text-muted-foreground">(hanya Anda yang melihat)</span></label>
    <Textarea id="lms-note" className="min-h-28" maxLength={LMS_LIMITS.note} disabled={note === null} placeholder={note === null ? 'Memuat…' : 'Tulis catatan untuk pelajaran ini…'}
      value={note ?? ''} onChange={(event) => setNote(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void save() }} />
    <div className="flex items-center gap-3">
      <Button size="sm" variant="outline" disabled={busy || !dirty} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan catatan'}</Button>
      {dirty && <span className="text-xs text-muted-foreground" role="status">Belum disimpan</span>}
    </div>
  </div>
}

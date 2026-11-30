/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import type { CourseState } from '../contract'
import { Button } from '@/ui/components/button'
import { api, loginHref, ProgressBar, resumeSlug, SignedOut, useCourseState, type IslandData } from './island'

const lessonHref = (data: IslandData, slug: string | undefined) => (slug ? `/courses/${data.course.slug}/lessons/${encodeURIComponent(slug)}` : undefined)

/** The course page's box: start or continue, join or leave, and the progress of an enrolled member. */
export function CourseBox({ data }: { data: IslandData }) {
  const [state, setState] = useCourseState(data.course.id)
  const [busy, setBusy] = useState(false)
  const start = lessonHref(data, data.lessons[0]?.slug)

  async function change(method: 'POST' | 'DELETE') {
    if (busy) return
    if (method === 'DELETE' && !confirm('Berhenti mengikuti kursus ini? Tanda selesai pada pelajarannya akan dihapus.')) return
    setBusy(true)
    try {
      setState(await api<CourseState>(`/api/lms/courses/${data.course.id}/enrollment`, method))
      toast.success(method === 'POST' ? 'Anda mengikuti kursus ini.' : 'Anda berhenti mengikuti kursus ini.')
    } catch (error) {
      if (error instanceof SignedOut) location.href = loginHref()
      else toast.error(error instanceof Error ? error.message : String(error))
    } finally { setBusy(false) }
  }

  if (state === undefined) return <div className="h-10 animate-pulse rounded-md bg-muted" aria-label="Memuat" />
  if (state === 'signed-out') return <>
    {start && <Button asChild className="w-full"><a href={start}>Mulai belajar</a></Button>}
    <p className="text-center text-sm text-muted-foreground"><a className="font-medium text-primary underline-offset-2 hover:underline" href={loginHref()}>Masuk</a> untuk mengikuti kursus dan menyimpan progres.</p>
  </>
  if (!state.enrolled) return <>
    <Button className="w-full" disabled={busy || !data.lessons.length} onClick={() => change('POST')}>{busy ? 'Memproses…' : 'Ikuti kursus'}</Button>
    {start && <Button asChild variant="outline" className="w-full"><a href={start}>Lihat pelajaran pertama</a></Button>}
  </>
  const done = state.completed.length
  const finished = data.lessons.length > 0 && done >= data.lessons.length
  return <>
    <ProgressBar done={done} total={data.lessons.length} />
    {data.lessons.length > 0 && <Button asChild className="w-full"><a href={lessonHref(data, resumeSlug(data, state.completed))}>{finished ? 'Ulangi dari awal' : done ? 'Lanjutkan belajar' : 'Mulai belajar'}</a></Button>}
    {finished && <p className="text-center text-sm font-medium text-success">Semua pelajaran selesai.</p>}
    <button type="button" className="w-full text-center text-xs text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50" disabled={busy} onClick={() => change('DELETE')}>Berhenti mengikuti</button>
  </>
}

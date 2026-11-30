/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { youtubeId, type Curriculum, type LessonSummary } from '@/features/lms/contract'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { request } from '@/ui/shared'

/** Videos read at the same time: a few, so YouTube does not start refusing the Worker. */
const PARALLEL = 3

type Run = { done: number; total: number; failed: LessonSummary[] }

/**
 * Reads the duration of every YouTube lesson of a course, one request per video through the admin duration route
 * (each request stays within the Worker's subrequest limit), then saves the changed ones in one write. Stopping saves
 * what was read so far.
 */
export function DurationFetch({ courseId, lessons, open, onOpenChange, onSaved }: {
  courseId: number
  lessons: LessonSummary[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (curriculum: Curriculum) => void
}) {
  const [overwrite, setOverwrite] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const [running, setRunning] = useState(false)
  const stop = useRef(false)
  const videos = lessons.filter((lesson) => youtubeId(lesson.video_url))
  const targets = videos.filter((lesson) => overwrite || lesson.duration_seconds === null)

  async function start() {
    stop.current = false
    setRunning(true)
    const found = new Map<number, number>()
    const failed: LessonSummary[] = []
    let done = 0
    setRun({ done, total: targets.length, failed })
    const queue = [...targets]
    const worker = async () => {
      for (let lesson = queue.shift(); lesson && !stop.current; lesson = queue.shift()) {
        try {
          const { seconds } = await request<{ seconds: number }>(`/api/admin/lms/youtube-duration?${new URLSearchParams({ url: lesson.video_url })}`)
          found.set(lesson.id, seconds)
        } catch { failed.push(lesson) }
        done += 1
        setRun({ done, total: targets.length, failed: [...failed] })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker))
    const changed = targets.filter((lesson) => found.has(lesson.id) && found.get(lesson.id) !== lesson.duration_seconds)
      .map((lesson) => ({ id: lesson.id, seconds: found.get(lesson.id)! }))
    try {
      if (changed.length) onSaved(await request<Curriculum>(`/api/admin/lms/courses/${courseId}/durations`, 'PUT', { durations: changed }))
      const summary = `${changed.length} durasi diperbarui${failed.length ? `, ${failed.length} video gagal dibaca` : ''}.`
      if (failed.length) toast.warning(summary)
      else toast.success(summary)
      if (!failed.length) close()
    } catch (error) { toast.error(error instanceof Error ? error.message : String(error)) }
    finally { setRunning(false) }
  }

  function close() {
    setRun(null)
    onOpenChange(false)
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!next && !running) close() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Ambil durasi dari YouTube</DialogTitle>
        <DialogDescription>
          {videos.length} pelajaran punya video YouTube; {videos.filter((lesson) => lesson.duration_seconds === null).length} di antaranya belum berdurasi.
          Durasi dibaca dari halaman tiap video, lalu disimpan sekaligus.
        </DialogDescription>
      </DialogHeader>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={overwrite} disabled={running} onCheckedChange={(value) => setOverwrite(value === true)} />
        Timpa durasi yang sudah ada
      </label>
      {run && <div className="space-y-2 text-sm">
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done}>
          <div className="h-full bg-primary transition-[width]" style={{ width: `${run.total ? (run.done / run.total) * 100 : 100}%` }} />
        </div>
        <p className="tabular-nums text-muted-foreground">{run.done} / {run.total} video dibaca{run.failed.length ? ` · ${run.failed.length} gagal` : ''}</p>
        {!running && run.failed.length > 0 && <div>
          <p className="font-medium">Gagal dibaca (isi manual atau coba lagi):</p>
          <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-muted-foreground">
            {run.failed.map((lesson) => <li key={lesson.id}>{lesson.title}</li>)}
          </ul>
        </div>}
      </div>}
      <DialogFooter>
        {running
          ? <Button variant="outline" onClick={() => { stop.current = true }}>Hentikan</Button>
          : <>
            <Button variant="outline" onClick={close}>Tutup</Button>
            <Button disabled={targets.length === 0} onClick={() => void start()}>Ambil {targets.length} durasi</Button>
          </>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

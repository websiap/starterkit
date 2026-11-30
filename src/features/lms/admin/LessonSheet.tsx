/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import { toast } from 'sonner'
import { formatDuration, LMS_LIMITS, parseDurationText, youtubeId, type Curriculum, type Lesson, type LessonInput } from '@/features/lms/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'

export type LessonTarget = { mode: 'new'; topicId: number; topicTitle: string } | { mode: 'edit'; id: number; topicTitle: string }

type Form = { title: string; slug: string; video_url: string; duration: string; content: string }
const empty: Form = { title: '', slug: '', video_url: '', duration: '', content: '' }
const formOf = (lesson: Lesson): Form => ({ title: lesson.title, slug: lesson.slug, video_url: lesson.video_url, duration: lesson.duration_seconds === null ? '' : formatDuration(lesson.duration_seconds), content: lesson.content })

/** Adds a lesson to a topic, or edits one (its content is loaded when the sheet opens). */
export function LessonSheet({ target, onClose, onSaved }: { target: LessonTarget | null; onClose: () => void; onSaved: (curriculum: Curriculum) => void }) {
  const [form, setForm] = useState<Form | null>(null)
  const [baseline, setBaseline] = useState<Form>(empty)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fetching, setFetching] = useState(false)

  useEffect(() => {
    setError('')
    if (!target) return setForm(null)
    if (target.mode === 'new') { setForm(empty); setBaseline(empty); return }
    setForm(null)
    let current = true
    request<Lesson>(`/api/admin/lms/lessons/${target.id}`).then((lesson) => { if (current) { setForm(formOf(lesson)); setBaseline(formOf(lesson)) } })
      .catch((failure) => { if (current) setError(failure instanceof Error ? failure.message : String(failure)) })
    return () => { current = false }
  }, [target])

  const set = (patch: Partial<Form>) => setForm((value) => (value ? { ...value, ...patch } : value))
  const dirty = form !== null && JSON.stringify(form) !== JSON.stringify(baseline)

  async function fetchDuration() {
    if (!form?.video_url || fetching) return
    setFetching(true)
    try {
      const { seconds } = await request<{ seconds: number }>(`/api/admin/lms/youtube-duration?${new URLSearchParams({ url: form.video_url })}`)
      set({ duration: formatDuration(seconds) })
      toast.success(`Durasi ${formatDuration(seconds)}.`)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : String(failure)) }
    finally { setFetching(false) }
  }

  async function save() {
    if (!form || !target || busy) return
    const duration_seconds = parseDurationText(form.duration)
    if (duration_seconds === undefined) return setError('Durasi: pakai j:mm:dd, m:dd, atau detik.')
    const input: LessonInput = { title: form.title, slug: form.slug, video_url: form.video_url, content: form.content, duration_seconds }
    setBusy(true); setError('')
    try {
      const saved = target.mode === 'new'
        ? await request<{ lesson: Lesson; curriculum: Curriculum }>(`/api/admin/lms/topics/${target.topicId}/lessons`, 'POST', input)
        : await request<{ lesson: Lesson; curriculum: Curriculum }>(`/api/admin/lms/lessons/${target.id}`, 'PUT', input)
      onSaved(saved.curriculum)
      toast.success(target.mode === 'new' ? 'Pelajaran ditambahkan.' : 'Pelajaran disimpan.')
      onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    finally { setBusy(false) }
  }

  return <FormSheet open={target !== null} onOpenChange={(open) => { if (!open) onClose() }} wide busy={busy} dirty={dirty} onSubmit={save}
    title={target?.mode === 'new' ? 'Pelajaran baru' : 'Edit pelajaran'} description={target ? `Topik: ${target.topicTitle}` : undefined}
    submitLabel={target?.mode === 'new' ? 'Tambah pelajaran' : 'Simpan'}>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {!form && !error && <p role="status" className="text-sm text-muted-foreground">Memuat pelajaran…</p>}
    {form && <fieldset disabled={busy} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="lesson-title">Judul</Label>
        <Input id="lesson-title" required autoFocus maxLength={LMS_LIMITS.title} value={form.title} onChange={(event) => set({ title: event.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="lesson-slug">Slug</Label>
        <Input id="lesson-slug" maxLength={LMS_LIMITS.slug} pattern="[a-z0-9-]+" placeholder={target?.mode === 'new' ? 'Dibuat dari judul' : ''} value={form.slug}
          onChange={(event) => set({ slug: event.target.value.toLowerCase() })} aria-describedby="lesson-slug-help" />
        <p id="lesson-slug-help" className="text-xs text-muted-foreground">Bagian akhir alamat pelajaran. Mengubahnya membuat tautan lama tidak berlaku.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="lesson-video">URL video YouTube</Label>
        <Input id="lesson-video" type="url" placeholder="https://youtu.be/…" maxLength={LMS_LIMITS.videoUrl} value={form.video_url} onChange={(event) => set({ video_url: event.target.value.trim() })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="lesson-duration">Durasi</Label>
        <div className="flex gap-2">
          <Input id="lesson-duration" className="w-32" inputMode="numeric" placeholder="m:dd" value={form.duration} onChange={(event) => set({ duration: event.target.value })} />
          <Button type="button" variant="outline" disabled={!youtubeId(form.video_url) || fetching} onClick={fetchDuration}><Clock />{fetching ? 'Mengambil…' : 'Ambil dari YouTube'}</Button>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="lesson-content">Teks pelajaran</Label>
        <Textarea id="lesson-content" className="min-h-48" maxLength={LMS_LIMITS.content} value={form.content} onChange={(event) => set({ content: event.target.value })} aria-describedby="lesson-content-help" />
        <p id="lesson-content-help" className="text-xs text-muted-foreground">Opsional, tampil di bawah video. Markdown: **tebal**, daftar dengan “-”, tautan [teks](https://…).</p>
      </div>
    </fieldset>}
  </FormSheet>
}

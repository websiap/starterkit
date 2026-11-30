/** @jsxImportSource react */
import { useState, type DragEvent, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, ClipboardPaste, Clock, ExternalLink, FileText, GripVertical, Pencil, PlayCircle, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatDuration, formatTotal, groupImport, LMS_LIMITS, type Curriculum, type CurriculumOrder, type LessonSummary, type Topic } from '@/features/lms/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { PasteImport, type ImportField } from '@/ui/paste/PasteImport'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { DurationFetch } from './DurationFetch'
import { LessonSheet, type LessonTarget } from './LessonSheet'
import { moveLesson, moveTopic, orderOf, sameOrder, stepLesson } from './order'

const IMPORT_FIELDS: ImportField[] = [
  { id: 'topic', label: 'Topik', required: true, aliases: ['topic', 'bab', 'section'] },
  { id: 'title', label: 'Judul pelajaran', required: true, aliases: ['judul', 'lesson', 'lesson_title', 'pelajaran', 'title'] },
  { id: 'video_url', label: 'URL video', aliases: ['youtube', 'youtube_url', 'url', 'video', 'link'], hint: 'Link YouTube, boleh kosong.' },
  { id: 'duration', label: 'Durasi', aliases: ['duration', 'durasi', 'waktu'], hint: 'j:mm:dd, m:dd, atau detik; boleh kosong.' },
]
const IMPORT_EXAMPLE = [['Topik', 'Judul pelajaran', 'URL video', 'Durasi'], ['Pengantar', 'Mengapa belajar tajwid', 'https://youtu.be/xxxxxxxxxxx', '12:34'], ['Pengantar', 'Adab membaca', '', '']]

type Drag = { kind: 'topic'; index: number } | { kind: 'lesson'; id: number }
type TopicDialog = { mode: 'new' } | { mode: 'rename'; topic: Topic }
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The curriculum of a saved course: topics and their lessons, in order. Every change is saved at once and the server
 * answers the whole curriculum, which replaces the one shown. Order changes by dragging (a pointer) or with Naik/Turun
 * in each row's menu (keyboard, touch).
 */
export function CurriculumEditor({ courseId, courseSlug, initial }: { courseId: number; courseSlug: string; initial: Curriculum }) {
  const [topics, setTopics] = useState(initial.topics)
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [topicDialog, setTopicDialog] = useState<TopicDialog | null>(null)
  const [lessonTarget, setLessonTarget] = useState<LessonTarget | null>(null)
  const [removingTopic, setRemovingTopic] = useState<Topic | null>(null)
  const [removingLesson, setRemovingLesson] = useState<LessonSummary | null>(null)
  const [importing, setImporting] = useState(false)
  const [fetchingDurations, setFetchingDurations] = useState(false)
  const lessons = topics.flatMap((topic) => topic.lessons)
  const total = lessons.reduce((sum, lesson) => sum + (lesson.duration_seconds ?? 0), 0)

  /** Runs a write that answers the curriculum; shows its error as a toast. */
  async function apply(write: () => Promise<Curriculum>, success?: string) {
    setBusy(true)
    try {
      setTopics((await write()).topics)
      if (success) toast.success(success)
    } catch (error) { toast.error(message(error)) }
    finally { setBusy(false) }
  }

  function reorder(next: CurriculumOrder) {
    if (busy || sameOrder(next, orderOf(topics))) return
    void apply(() => request<Curriculum>(`/api/admin/lms/courses/${courseId}/order`, 'PUT', { topics: next }))
  }

  function dropOnTopic(event: DragEvent, topicIndex: number) {
    event.preventDefault()
    setOver(null)
    if (!drag) return
    if (drag.kind === 'topic') reorder(moveTopic(orderOf(topics), drag.index, topicIndex))
    else reorder(moveLesson(orderOf(topics), drag.id, topics[topicIndex]!.id, topics[topicIndex]!.lessons.length))
    setDrag(null)
  }

  function dropOnLesson(event: DragEvent, topic: Topic, index: number) {
    if (drag?.kind !== 'lesson') return
    event.preventDefault()
    event.stopPropagation()
    setOver(null)
    reorder(moveLesson(orderOf(topics), drag.id, topic.id, index))
    setDrag(null)
  }

  const allowDrop = (key: string) => (event: DragEvent) => { if (drag) { event.preventDefault(); setOver(key) } }

  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <CardTitle>Kurikulum</CardTitle>
        <CardDescription>{topics.length} topik · {lessons.length} pelajaran{total ? ` · ${formatTotal(total)}` : ''}. Seret baris untuk mengubah urutan.</CardDescription>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy || lessons.length === 0} onClick={() => setFetchingDurations(true)}><Clock />Ambil durasi YouTube</Button>
        <Button variant="outline" onClick={() => setImporting(true)}><ClipboardPaste />Tempel dari spreadsheet</Button>
        <Button onClick={() => setTopicDialog({ mode: 'new' })}><Plus />Topik</Button>
      </div>
    </CardHeader>
    <CardContent className="space-y-4">
      {topics.length === 0 && <EmptyState icon={FileText} title="Belum ada topik" description="Tambahkan topik, lalu pelajaran di dalamnya. Atau tempel daftar pelajaran dari spreadsheet." />}
      {topics.map((topic, topicIndex) => <section key={topic.id} aria-label={topic.title}
        className={cn('rounded-lg border bg-background', over === `topic-${topic.id}` && 'ring-2 ring-primary', busy && 'opacity-70')}
        onDragOver={allowDrop(`topic-${topic.id}`)} onDragLeave={() => setOver(null)} onDrop={(event) => dropOnTopic(event, topicIndex)}>
        <header className="flex items-center gap-2 border-b px-2 py-2">
          <span draggable={!busy} onDragStart={() => setDrag({ kind: 'topic', index: topicIndex })} onDragEnd={() => setDrag(null)}
            className="hidden cursor-grab text-muted-foreground sm:block" title="Seret untuk memindahkan topik"><GripVertical className="size-4" /></span>
          <h3 className="min-w-0 flex-1 truncate font-medium"><span className="mr-1.5 text-muted-foreground">{topicIndex + 1}.</span>{topic.title}</h3>
          <Button size="sm" variant="ghost" aria-label={`Tambah pelajaran ke ${topic.title}`} onClick={() => setLessonTarget({ mode: 'new', topicId: topic.id, topicTitle: topic.title })}><Plus /><span className="hidden sm:inline">Pelajaran</span></Button>
          <RowActions label={`Aksi untuk topik ${topic.title}`}
            actions={[
              { label: 'Ubah nama', icon: Pencil, onSelect: () => setTopicDialog({ mode: 'rename', topic }) },
              { label: 'Naikkan', icon: ArrowUp, disabled: topicIndex === 0 || busy, onSelect: () => reorder(moveTopic(orderOf(topics), topicIndex, topicIndex - 1)) },
              { label: 'Turunkan', icon: ArrowDown, disabled: topicIndex === topics.length - 1 || busy, onSelect: () => reorder(moveTopic(orderOf(topics), topicIndex, topicIndex + 1)) },
            ]}
            danger={[{ label: 'Hapus topik', icon: Trash2, onSelect: () => setRemovingTopic(topic) }]} />
        </header>
        {topic.lessons.length === 0
          ? <p className="px-4 py-3 text-sm text-muted-foreground">Belum ada pelajaran. Tambahkan, atau seret pelajaran ke sini.</p>
          : <ol className="divide-y">
            {topic.lessons.map((lesson, index) => {
              const first = topicIndex === 0 && index === 0
              const last = topicIndex === topics.length - 1 && index === topic.lessons.length - 1
              return <li key={lesson.id} draggable={!busy}
                onDragStart={(event) => { event.stopPropagation(); setDrag({ kind: 'lesson', id: lesson.id }) }} onDragEnd={() => setDrag(null)}
                onDragOver={(event) => { if (drag?.kind === 'lesson') { event.preventDefault(); event.stopPropagation(); setOver(`lesson-${lesson.id}`) } }}
                onDrop={(event) => dropOnLesson(event, topic, index)}
                className={cn('flex items-center gap-2 px-2 py-2 text-sm', over === `lesson-${lesson.id}` && 'border-t-2 border-t-primary', drag?.kind === 'lesson' && drag.id === lesson.id && 'opacity-40')}>
                <GripVertical className="hidden size-4 shrink-0 cursor-grab text-muted-foreground sm:block" aria-hidden />
                {lesson.video_url ? <PlayCircle className="size-4 shrink-0 text-muted-foreground" aria-label="Video" /> : <FileText className="size-4 shrink-0 text-muted-foreground" aria-label="Teks" />}
                <button type="button" className="min-w-0 flex-1 text-left hover:text-primary hover:underline" onClick={() => setLessonTarget({ mode: 'edit', id: lesson.id, topicTitle: topic.title })}>
                  <span className="block truncate">{lesson.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{lesson.slug}</span>
                </button>
                <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{lesson.duration_seconds ? formatDuration(lesson.duration_seconds) : '–'}</span>
                <RowActions label={`Aksi untuk ${lesson.title}`}
                  actions={[
                    { label: 'Edit', icon: Pencil, onSelect: () => setLessonTarget({ mode: 'edit', id: lesson.id, topicTitle: topic.title }) },
                    { label: 'Lihat di situs', icon: ExternalLink, to: `/courses/${courseSlug}/lessons/${lesson.slug}`, external: true },
                    { label: 'Naikkan', icon: ArrowUp, disabled: first || busy, onSelect: () => reorder(stepLesson(orderOf(topics), lesson.id, -1)) },
                    { label: 'Turunkan', icon: ArrowDown, disabled: last || busy, onSelect: () => reorder(stepLesson(orderOf(topics), lesson.id, 1)) },
                  ]}
                  danger={[{ label: 'Hapus pelajaran', icon: Trash2, onSelect: () => setRemovingLesson(lesson) }]} />
              </li>
            })}
          </ol>}
      </section>)}
    </CardContent>

    <TopicTitleDialog target={topicDialog} onClose={() => setTopicDialog(null)} onSave={async (title) => {
      const target = topicDialog!
      const curriculum = target.mode === 'new'
        ? await request<Curriculum>(`/api/admin/lms/courses/${courseId}/topics`, 'POST', { title })
        : await request<Curriculum>(`/api/admin/lms/topics/${target.topic.id}`, 'PUT', { title })
      setTopics(curriculum.topics)
      toast.success(target.mode === 'new' ? 'Topik ditambahkan.' : 'Nama topik diubah.')
    }} />

    <LessonSheet target={lessonTarget} onClose={() => setLessonTarget(null)} onSaved={(curriculum) => setTopics(curriculum.topics)} />

    <ConfirmDialog open={removingTopic !== null} onOpenChange={(open) => { if (!open) setRemovingTopic(null) }} destructive confirmLabel="Hapus"
      title={`Hapus topik “${removingTopic?.title ?? ''}”?`}
      description={`${removingTopic?.lessons.length ?? 0} pelajaran di dalamnya, beserta progres dan catatan anggota, ikut terhapus.`}
      onConfirm={async () => { setTopics((await request<Curriculum>(`/api/admin/lms/topics/${removingTopic!.id}`, 'DELETE')).topics); toast.success('Topik dihapus.') }} />
    <ConfirmDialog open={removingLesson !== null} onOpenChange={(open) => { if (!open) setRemovingLesson(null) }} destructive confirmLabel="Hapus"
      title={`Hapus pelajaran “${removingLesson?.title ?? ''}”?`} description="Progres dan catatan anggota pada pelajaran ini ikut terhapus."
      onConfirm={async () => { setTopics((await request<Curriculum>(`/api/admin/lms/lessons/${removingLesson!.id}`, 'DELETE')).topics); toast.success('Pelajaran dihapus.') }} />

    <DurationFetch courseId={courseId} lessons={lessons} open={fetchingDurations} onOpenChange={setFetchingDurations} onSaved={(curriculum) => setTopics(curriculum.topics)} />

    <PasteImport open={importing} onOpenChange={setImporting} title="Tempel dari spreadsheet" fields={IMPORT_FIELDS} example={IMPORT_EXAMPLE} maxRows={LMS_LIMITS.importLessons}
      description="Salin baris dari Excel atau Google Sheets: topik, judul pelajaran, URL video, durasi. Pelajaran ditambahkan ke topik dengan nama yang sama, atau ke topik baru di akhir."
      preview={async (records) => groupImport(records).issues}
      commit={async (records) => {
        const { topics: grouped, issues } = groupImport(records)
        if (issues.length) throw new Error('Perbaiki baris yang ditandai dulu.')
        const curriculum = await request<Curriculum>(`/api/admin/lms/courses/${courseId}/import`, 'POST', { topics: grouped })
        setTopics(curriculum.topics)
        return `${records.length} pelajaran ditambahkan ke ${grouped.length} topik.`
      }} />
  </Card>
}

function TopicTitleDialog({ target, onClose, onSave }: { target: TopicDialog | null; onClose: () => void; onSave: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState<TopicDialog | null>(null)
  if (target !== opened) { setOpened(target); setTitle(target?.mode === 'rename' ? target.topic.title : '') }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !title.trim()) return
    setBusy(true)
    try { await onSave(title.trim()); onClose() }
    catch (error) { toast.error(message(error)) }
    finally { setBusy(false) }
  }

  return <Dialog open={target !== null} onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{target?.mode === 'rename' ? 'Ubah nama topik' : 'Topik baru'}</DialogTitle>
          <DialogDescription>{target?.mode === 'rename' ? 'Nama baru tampil di halaman kursus dan pemutar.' : 'Topik baru ditambahkan di akhir kurikulum.'}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="topic-title">Nama topik</Label>
          <Input id="topic-title" autoFocus required maxLength={LMS_LIMITS.title} value={title} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy || !title.trim()}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

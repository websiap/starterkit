/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { LMS_LIMITS, slugify, type Course, type CourseInput, type Curriculum } from '@/features/lms/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import { CurriculumEditor } from './CurriculumEditor'

const empty: CourseInput = { title: '', slug: '', description: '', image_url: '', status: 'draft' }
const fields = (course: Course): CourseInput => ({ title: course.title, slug: course.slug, description: course.description, image_url: course.image_url, status: course.status })

/** `/admin/courses/new` and `/admin/courses/:id`: the course's fields, then (once saved) its curriculum. */
export default function CourseRoute() {
  const { id } = useParams()
  if (!id) return <CourseEditor key="new" />
  return <ExistingCourse key={id} id={id} />
}

function ExistingCourse({ id }: { id: string }) {
  // The form reads `data` once, so never start from a cached copy that a refetch could not update.
  const { data, error } = useQuery<Curriculum>({ queryKey: [`/api/admin/lms/courses/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  if (error) return error.message === 'Kursus tidak ditemukan.' || error.message === 'ID tidak valid.' ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return data ? <CourseEditor curriculum={data} /> : <p role="status">Memuat kursus…</p>
}

function CourseEditor({ curriculum }: { curriculum?: Curriculum }) {
  const initial = curriculum ? fields(curriculum.course) : empty
  const [form, setForm] = useState(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(curriculum?.course)
  // A new course's slug follows its title until someone edits the slug.
  const [slugTouched, setSlugTouched] = useState(Boolean(curriculum))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()
  const set = (patch: Partial<CourseInput>) => setForm((current) => ({ ...current, ...patch }))

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const course = await request<Course>(saved ? `/api/admin/lms/courses/${saved.id}` : '/api/admin/lms/courses', saved ? 'PUT' : 'POST', form)
      setForm(fields(course)); setBaseline(fields(course)); setSaved(course)
      if (!saved) { bypass.current = true; await navigate(`/admin/courses/${course.id}`, { replace: true }) }
      else setNotice(course.status === 'published' ? 'Tersimpan. Kursus terbit.' : 'Tersimpan sebagai draf.')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal menyimpan kursus.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title={saved ? saved.title : 'Kursus baru'} back={{ to: '/admin/courses', label: 'Semua kursus' }}
      description={saved ? `/courses/${saved.slug}` : 'Isi judul dan slug, simpan, lalu susun kurikulumnya.'}
      actions={saved && <Button variant="outline" asChild><a href={`/courses/${saved.slug}`} target="_blank" rel="noreferrer"><ExternalLink />{saved.status === 'published' ? 'Lihat di situs' : 'Pratinjau'}</a></Button>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <Card>
      <CardHeader><CardTitle>Detail kursus</CardTitle></CardHeader>
      <CardContent><form onSubmit={save}><fieldset disabled={busy} className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="course-title">Judul</Label>
          <Input id="course-title" required autoFocus={!saved} maxLength={LMS_LIMITS.title} value={form.title}
            onChange={(event) => set({ title: event.target.value, ...(slugTouched ? {} : { slug: slugify(event.target.value) }) })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="course-slug">Slug</Label>
          <Input id="course-slug" required maxLength={LMS_LIMITS.slug} pattern="[a-z0-9-]+" value={form.slug} aria-describedby="course-slug-help"
            onChange={(event) => { setSlugTouched(true); set({ slug: event.target.value.toLowerCase() }) }} />
          <p id="course-slug-help" className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung. Mengubahnya mengubah alamat halaman.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="course-status">Status</Label>
          <select id="course-status" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.status} onChange={(event) => set({ status: event.target.value as CourseInput['status'] })}>
            <option value="draft">Draf — hanya admin</option>
            <option value="published">Terbit — tampil di katalog</option>
          </select>
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="course-image">URL gambar</Label>
          <Input id="course-image" type="url" placeholder="https://…" maxLength={LMS_LIMITS.imageUrl} value={form.image_url.startsWith('data:') ? '' : form.image_url}
            onChange={(event) => set({ image_url: event.target.value })} aria-describedby="course-image-help" />
          <p id="course-image-help" className="text-xs text-muted-foreground">{form.image_url.startsWith('data:') ? 'Gambar tersimpan dari impor. Isi URL untuk menggantinya.' : 'Kosongkan untuk memakai thumbnail video pertama.'}</p>
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="course-description">Deskripsi</Label>
          <Textarea id="course-description" className="min-h-36" maxLength={LMS_LIMITS.description} value={form.description} onChange={(event) => set({ description: event.target.value })} aria-describedby="course-description-help" />
          <p id="course-description-help" className="text-xs text-muted-foreground">Markdown: **tebal**, *miring*, daftar dengan “-”, tautan [teks](https://…).</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <Button type="submit">{busy ? 'Menyimpan…' : saved ? 'Simpan perubahan' : 'Buat kursus'}</Button>
          {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
        </div>
      </fieldset></form></CardContent>
    </Card>
    {saved && curriculum && <CurriculumEditor courseId={saved.id} courseSlug={saved.slug} initial={curriculum} />}
  </div>
}

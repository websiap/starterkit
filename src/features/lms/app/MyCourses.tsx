/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { GraduationCap } from 'lucide-react'
import type { MyCourse } from '@/features/lms/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'

const lessonHref = (course: MyCourse, slug: string) => `/courses/${course.slug}/lessons/${encodeURIComponent(slug)}`

/** "Kursus saya": the member's courses with progress and a link to continue (the public player, a full page load). */
export default function MyCourses() {
  const { user } = useOutletContext<Workspace>()
  const { data, error } = useQuery<MyCourse[]>({ queryKey: ['/api/lms/my-courses'] })
  return <div className="space-y-6">
    <PageHeader title="Kursus saya" description={`Halo, ${user.display_name || user.username}. Lanjutkan dari pelajaran terakhir yang belum selesai.`}
      actions={<Button variant="outline" asChild><a href="/">Katalog kursus</a></Button>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-64 rounded-xl" />)}</div>}
    {data?.length === 0 && <EmptyState icon={GraduationCap} title="Belum ada kursus" description="Pilih kursus dari katalog, lalu tekan Ikuti kursus."
      action={<Button asChild><a href="/">Lihat katalog</a></Button>} />}
    {data && data.length > 0 && <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {data.map((course) => {
        const percent = course.lesson_count ? Math.round((course.completed_count / course.lesson_count) * 100) : 0
        const target = course.next_lesson ?? course.first_lesson
        return <li key={course.id} className="flex flex-col overflow-hidden rounded-xl border bg-card">
          <a href={`/courses/${course.slug}`} className="aspect-video bg-muted">
            {course.image_url ? <img src={course.image_url} alt="" loading="lazy" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-3xl font-semibold text-muted-foreground">{course.title.slice(0, 1)}</span>}
          </a>
          <div className="flex flex-1 flex-col gap-3 p-4">
            <a href={`/courses/${course.slug}`} className="font-semibold leading-snug hover:text-primary">{course.title}</a>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground"><span>{course.completed_count} / {course.lesson_count} pelajaran</span><span className="tabular-nums">{percent}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={`Progres ${course.title}`}>
                <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
              </div>
            </div>
            {target && <Button asChild className="mt-auto"><a href={lessonHref(course, target)}>{course.next_lesson === null ? 'Ulangi' : course.completed_count ? 'Lanjutkan' : 'Mulai'}</a></Button>}
          </div>
        </li>
      })}
    </ul>}
  </div>
}

import type { Course, LessonSummary, Topic } from '@/features/lms/contract'
import { formatDuration, formatTotal, youtubeId } from '@/features/lms/contract'

export const lessonPath = (courseSlug: string, lessonSlug: string) => `/courses/${courseSlug}/lessons/${encodeURIComponent(lessonSlug)}`

/** The course's own image, else the first lesson video's thumbnail. A `data:` image is fine on the page, not in og:image. */
export function courseImage(course: Course, topics?: Topic[]): string {
  if (course.image_url) return course.image_url
  const video = topics?.flatMap((topic) => topic.lessons).find((lesson) => youtubeId(lesson.video_url))
  return video ? thumbnail(video.video_url) : ''
}
export const thumbnail = (url: string) => { const id = youtubeId(url); return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '' }
export const shareableImage = (url: string) => (/^https:\/\//.test(url) ? url : '')

/** `PT1H2M3S` for structured data. */
export const isoDuration = (seconds: number) => `PT${Math.floor(seconds / 3600)}H${Math.floor((seconds % 3600) / 60)}M${seconds % 60}S`

export const Stats = ({ lessons, seconds }: { lessons: number; seconds: number }) =>
  <span>{lessons} pelajaran{seconds > 0 && <> · {formatTotal(seconds)}</>}</span>

export function PreviewBanner() {
  return <div class="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">Pratinjau draf: hanya admin yang bisa melihat halaman ini.</div>
}

const PlayIcon = () => <svg viewBox="0 0 24 24" class="size-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5z" fill="currentColor" stroke="none" /></svg>
const TextIcon = () => <svg viewBox="0 0 24 24" class="size-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 4h9l3 3v13H6z" /><path d="M9 11h6M9 15h6" /></svg>

/**
 * The curriculum: topics with their lessons, each a link. `current` marks the lesson being watched. Each lesson carries
 * `data-lesson` so the island can tick the completed ones.
 */
export function CurriculumList({ courseSlug, topics, current, compact }: { courseSlug: string; topics: Topic[]; current?: number; compact?: boolean }) {
  return <ol class="space-y-4">
    {topics.map((topic, index) => <li key={topic.id}>
      <p class={`mb-1.5 font-semibold ${compact ? 'text-sm' : ''}`}><span class="mr-1.5 text-muted-foreground">{index + 1}.</span>{topic.title}</p>
      <ol class="divide-y rounded-lg border bg-card">
        {topic.lessons.map((lesson: LessonSummary) => {
          const active = lesson.id === current
          return <li key={lesson.id}>
            <a href={lessonPath(courseSlug, lesson.slug)} data-lesson={lesson.id} aria-current={active ? 'page' : undefined}
              class={`flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted ${active ? 'bg-muted font-medium text-primary' : ''}`}>
              {lesson.video_url ? <PlayIcon /> : <TextIcon />}
              <span class="min-w-0 flex-1">{lesson.title}</span>
              <span data-done class="hidden text-xs font-medium text-success">Selesai</span>
              {lesson.duration_seconds ? <span class="shrink-0 tabular-nums text-xs text-muted-foreground">{formatDuration(lesson.duration_seconds)}</span> : null}
            </a>
          </li>
        })}
      </ol>
    </li>)}
  </ol>
}

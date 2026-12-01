import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { formatDuration, validSlug, youtubeId } from '@/features/lms/contract'
import { plainText, renderMarkdown } from '@/features/lms/markdown'
import { baseUrl, Island, publicPage } from '@/features/lms/site/Document'
import { withDrafts } from '@/features/lms/site/load'
import { CurriculumList, isoDuration, lessonPath, PreviewBanner, thumbnail } from '@/features/lms/site/parts'
import { database } from '@/server/db'

/**
 * The player: the video, the lesson's text, previous/next, and the curriculum beside it (below it on phones). Public;
 * the island adds, for an enrolled member, the complete button, progress and a private note, and for everyone the
 * switch that goes on to the next lesson when the video ends.
 */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')!
  const lessonSlug = c.req.param('lesson')!
  const found = validSlug(slug) && validSlug(lessonSlug) ? await withDrafts(c, (drafts) => database(c.env).lmsPublicLesson(slug, lessonSlug, drafts)) : null
  if (!found) return c.notFound()
  const { value: { course, topics, lesson }, preview } = found
  const all = topics.flatMap((topic) => topic.lessons)
  const index = all.findIndex((item) => item.id === lesson.id)
  const previous = all[index - 1]
  const next = all[index + 1]
  const topic = topics.find((item) => item.id === lesson.topic_id)
  const video = youtubeId(lesson.video_url)
  const description = plainText(lesson.content) || `${lesson.title} — ${topic?.title ?? course.title}, ${course.title}.`
  const path = lessonPath(course.slug, lesson.slug)
  const base = baseUrl(c)
  const jsonLd = video
    ? {
      '@context': 'https://schema.org', '@type': 'VideoObject', name: lesson.title, description,
      thumbnailUrl: thumbnail(lesson.video_url), embedUrl: `https://www.youtube-nocookie.com/embed/${video}`, url: `${base}${path}`,
      ...(lesson.duration_seconds ? { duration: isoDuration(lesson.duration_seconds) } : {}),
      isPartOf: { '@type': 'Course', name: course.title, url: `${base}/courses/${course.slug}` },
    }
    : { '@context': 'https://schema.org', '@type': 'LearningResource', name: lesson.title, description, url: `${base}${path}`, isPartOf: { '@type': 'Course', name: course.title, url: `${base}/courses/${course.slug}` } }

  const nav = <div class="flex flex-wrap items-center justify-between gap-3">
    {previous ? <a href={lessonPath(course.slug, previous.slug)} class="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-muted" rel="prev">← Sebelumnya</a> : <span />}
    {next ? <a href={lessonPath(course.slug, next.slug)} class="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-muted" rel="next">Berikutnya →</a> : <span />}
  </div>

  return publicPage(c, {
    title: `${lesson.title} · ${course.title}`, description, path, image: video ? thumbnail(lesson.video_url) : undefined,
    type: video ? 'video.other' : 'article', noindex: preview, jsonLd,
  }, <>
    {preview && <PreviewBanner />}
    <main class="mx-auto max-w-6xl px-4 py-6 lg:py-8">
      <nav class="mb-4 flex min-w-0 gap-1.5 text-sm text-muted-foreground" aria-label="Breadcrumb">
        <a href="/" class="shrink-0 hover:text-foreground">Kursus</a><span>/</span>
        <a href={`/courses/${course.slug}`} class="truncate hover:text-foreground">{course.title}</a>
      </nav>
      <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <article class="min-w-0 space-y-5">
          {video
            ? <div id="lms-player" class="relative aspect-video overflow-hidden rounded-xl bg-black">
              <iframe class="size-full" src={`https://www.youtube-nocookie.com/embed/${video}?rel=0&enablejsapi=1`} title={lesson.title} loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen />
            </div>
            : lesson.video_url
              ? <a href={lesson.video_url} target="_blank" rel="noopener noreferrer nofollow" class="block rounded-xl border bg-muted p-6 text-center text-sm hover:underline">Buka video ↗</a>
              : null}
          <header>
            {topic && <p class="text-sm text-muted-foreground">{topic.title}</p>}
            <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">{lesson.title}</h1>
            {lesson.duration_seconds ? <p class="mt-1 text-sm text-muted-foreground">Durasi {formatDuration(lesson.duration_seconds)}</p> : null}
          </header>
          <Island page="lesson" />
          {lesson.content && <div class="lms-prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(lesson.content) }} />}
          {nav}
        </article>
        <aside class="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
          <details class="group lg:pointer-events-none" open>
            <summary class="mb-3 flex cursor-pointer list-none items-center justify-between font-semibold lg:cursor-default">
              <span>Kurikulum</span><span class="text-sm font-normal text-muted-foreground lg:hidden">{index + 1} / {all.length}</span>
            </summary>
            <div class="lg:pointer-events-auto"><CurriculumList courseSlug={course.slug} topics={topics} current={lesson.id} compact /></div>
          </details>
        </aside>
      </div>
    </main>
  </>, {
    page: 'lesson',
    data: { course: { id: course.id, slug: course.slug }, lesson: { id: lesson.id }, next: next ? lessonPath(course.slug, next.slug) : null, lessons: all.map((item) => ({ id: item.id, slug: item.slug })) },
  })
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { validSlug } from '@/features/lms/contract'
import { plainText, renderMarkdown } from '@/features/lms/markdown'
import { baseUrl, Island, publicPage } from '@/features/lms/site/Document'
import { withDrafts } from '@/features/lms/site/load'
import { courseImage, CurriculumList, lessonPath, PreviewBanner, shareableImage, Stats } from '@/features/lms/site/parts'
import { database } from '@/server/db'

/** A course: description, curriculum, and the start button (the island adds enrollment and progress). */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')!
  const found = validSlug(slug) ? await withDrafts(c, (drafts) => database(c.env).lmsPublicCourse(slug, drafts)) : null
  if (!found) return c.notFound()
  const { value: { course, topics, lesson_count, duration_seconds }, preview } = found
  const first = topics.flatMap((topic) => topic.lessons)[0]
  const image = courseImage(course, topics)
  const description = plainText(course.description)
  const base = baseUrl(c)
  return publicPage(c, {
    title: course.title, description, path: `/courses/${course.slug}`, image: shareableImage(image), noindex: preview,
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'Course', name: course.title, description: description || course.title,
      url: `${base}/courses/${course.slug}`, inLanguage: 'id',
      provider: { '@type': 'Organization', name: siteTitle(c.get('publicSettings')), sameAs: base },
      ...(shareableImage(image) ? { image: shareableImage(image) } : {}),
    },
  }, <>
    {preview && <PreviewBanner />}
    <main class="mx-auto max-w-6xl px-4 py-8 lg:py-10">
      <nav class="mb-4 text-sm text-muted-foreground"><a href="/" class="hover:text-foreground">Semua kursus</a></nav>
      <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section>
          <h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">{course.title}</h1>
          <p class="mt-2 text-muted-foreground"><Stats lessons={lesson_count} seconds={duration_seconds} /></p>
          {course.description && <div class="lms-prose mt-6 max-w-3xl" dangerouslySetInnerHTML={{ __html: renderMarkdown(course.description) }} />}
          <h2 class="mb-4 mt-10 text-xl font-semibold">Kurikulum</h2>
          {topics.length ? <CurriculumList courseSlug={course.slug} topics={topics} /> : <p class="text-muted-foreground">Kurikulum belum tersedia.</p>}
        </section>
        <aside class="order-first lg:sticky lg:top-20 lg:order-none lg:self-start">
          <div class="overflow-hidden rounded-xl border bg-card shadow-xs">
            {image && <img src={image} alt="" class="aspect-video w-full object-cover" />}
            <Island page="course" class="space-y-3 p-4">
              {first && <a href={lessonPath(course.slug, first.slug)} class="flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Mulai belajar</a>}
            </Island>
          </div>
        </aside>
      </div>
    </main>
  </>, { page: 'course', data: { course: { id: course.id, slug: course.slug }, lessons: topics.flatMap((topic) => topic.lessons.map((lesson) => ({ id: lesson.id, slug: lesson.slug }))) } })
}

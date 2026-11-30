import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { baseUrl, publicPage } from '@/features/lms/site/Document'
import { Stats, thumbnail } from '@/features/lms/site/parts'
import { database } from '@/server/db'

/** The catalog of published courses (replaces the starter's home page). */
export const GET: Handler<Env> = async (c) => {
  const courses = await database(c.env).lmsListCourses(false)
  const settings = c.get('publicSettings')
  const site = siteTitle(settings)
  const description = settings?.['lms.siteDescription'] ?? ''
  const base = baseUrl(c)
  return publicPage(c, {
    path: '/',
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'ItemList', name: site,
      itemListElement: courses.map((course, index) => ({ '@type': 'ListItem', position: index + 1, url: `${base}/courses/${course.slug}`, name: course.title })),
    },
  }, <main class="mx-auto max-w-6xl px-4 py-10">
    <section class="mb-10 max-w-2xl">
      <h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">{site}</h1>
      {description && <p class="mt-3 text-lg text-muted-foreground">{description}</p>}
    </section>
    {courses.length === 0
      ? <p class="rounded-lg border border-dashed p-10 text-center text-muted-foreground">Belum ada kursus yang terbit.</p>
      : <ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {courses.map((course) => { const image = course.image_url || thumbnail(course.first_video_url ?? ''); return <li key={course.id}>
          <a href={`/courses/${course.slug}`} class="group block h-full overflow-hidden rounded-xl border bg-card shadow-xs transition hover:shadow-md">
            <div class="aspect-video bg-muted">
              {image
                ? <img src={image} alt="" loading="lazy" class="size-full object-cover" />
                : <div class="flex size-full items-center justify-center text-4xl font-semibold text-muted-foreground">{course.title.slice(0, 1)}</div>}
            </div>
            <div class="p-4">
              <h2 class="font-semibold leading-snug group-hover:text-primary">{course.title}</h2>
              <p class="mt-1 text-sm text-muted-foreground"><Stats lessons={course.lesson_count} seconds={course.duration_seconds} /></p>
            </div>
          </a>
        </li> })}
      </ul>}
  </main>)
}

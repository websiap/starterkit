import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { validSlug } from '@/features/lms/contract'
import { withDrafts } from '@/features/lms/site/load'
import { lessonPath } from '@/features/lms/site/parts'
import { database } from '@/server/db'

/** The first lesson of the course (the course page itself when it has none). */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')!
  const found = validSlug(slug) ? await withDrafts(c, (drafts) => database(c.env).lmsPublicCourse(slug, drafts)) : null
  if (!found) return c.notFound()
  const first = found.value.topics.flatMap((topic) => topic.lessons)[0]
  return c.redirect(first ? lessonPath(slug, first.slug) : `/courses/${slug}`)
}

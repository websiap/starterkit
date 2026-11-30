import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { validSlug } from '@/features/lms/contract'
import { withDrafts } from '@/features/lms/site/load'
import { lessonPath } from '@/features/lms/site/parts'
import { database } from '@/server/db'

/** An enrolled member's first lesson not completed; else the first lesson (the course page when it has none). */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')!
  const db = database(c.env)
  const found = validSlug(slug) ? await withDrafts(c, (drafts) => db.lmsPublicCourse(slug, drafts)) : null
  if (!found) return c.notFound()
  const { user } = await db.authStatus(sessionToken(c))
  const resume = user && !found.preview ? await db.lmsResumeLesson(user.id, slug) : null
  const first = found.value.topics.flatMap((topic) => topic.lessons)[0]
  const target = resume ?? first?.slug
  return c.redirect(target ? lessonPath(slug, target) : `/courses/${slug}`)
}

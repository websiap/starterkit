import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { positiveId, questionPath } from '../../../../contract'
import { plainText } from '../../../../markdown'
import { notFound, page } from '../../../../site/Document'
import { QuestionBody } from '../../../../site/question'
import { forVisitors, sessionOf } from '../../../../site/session'
import { qaPage } from '../../../../site/structured-data'

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), db = database(c.env)
  const id = positiveId(c.req.param('id')), number = positiveId(c.req.query('halaman')) ?? 1, answer = positiveId(c.req.query('jawaban'))
  const data = id && await forVisitors(session, `question:${id}:${number}:${answer}`, () => db.urunjawabQuestion(session?.user.id ?? null, id, number, answer))
  if (!data) return notFound(c, session, 'Pertanyaan tidak ditemukan')
  const { question, rights } = data, path = questionPath(question), url = new URL(c.req.url)
  if (c.req.param('slug') !== question.slug) return c.redirect(path + url.search, 301)
  // The answer form asks Turnstile of an account that is not approved yet.
  const answers = session && question.status === 'published' && !question.closed_reason && !data.own_answer
  const turnstile = answers && !rights?.approved ? (await db.urunjawabTurnstile(session.user.id))?.siteKey ?? '' : ''
  return page(c, session, {
    title: question.title, description: plainText(question.body) || question.title, canonical: data.page > 1 ? `${path}?halaman=${data.page}` : path,
    noindex: question.status !== 'published', jsonLd: qaPage(url.origin, data),
  }, <QuestionBody data={data} />, { page: 'question', id: question.id, title: question.title, createTag: rights?.createTag ?? false, form: answers ? { approved: rights?.approved ?? false, turnstile } : null })
}

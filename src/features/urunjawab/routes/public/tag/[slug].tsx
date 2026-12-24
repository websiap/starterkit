import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { page, notFound } from '../../../site/Document'
import { ListBody, popularOf, sortOf } from '../../../site/list'
import { forVisitors, sessionOf } from '../../../site/session'

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), db = database(c.env)
  const slug = c.req.param('slug')!, sort = sortOf(c.req.query('urut')), cursor = c.req.query('setelah')?.slice(0, 60) ?? null
  const [found, tags] = await Promise.all([
    forVisitors(session, `tag:${slug}:${sort}:${cursor}`, () => db.urunjawabTagQuestions(slug, sort, cursor)), forVisitors(session, 'tags', () => db.urunjawabTags()),
  ])
  if (!found) return notFound(c, session, 'Tag tidak ditemukan')
  const { tag, list } = found, path = `/tag/${tag.slug}`
  return page(c, session, { title: `Pertanyaan tentang ${tag.name}`, description: tag.description || `Pertanyaan dan jawaban tentang ${tag.name}.`, canonical: path, noindex: cursor !== null || !tag.question_count },
    <ListBody title={`Tag: ${tag.name}`} intro={tag.description || 'Belum ada keterangan untuk tag ini.'} path={path} sort={sort} list={list} first={cursor === null}
      popular={popularOf(tags)} moreLink={list.next && `${path}?urut=${sort}&setelah=${encodeURIComponent(list.next)}`}
      empty={<p>{sort === 'belum' && tag.question_count ? 'Semua pertanyaan di sini sudah punya jawaban.' : 'Belum ada pertanyaan dengan tag ini.'}</p>} />)
}

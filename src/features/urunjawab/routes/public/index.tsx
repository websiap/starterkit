import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { page } from '../../site/Document'
import { ListBody, popularOf, sortOf } from '../../site/list'
import { PRIMARY } from '../../site/parts'
import { forVisitors, sessionOf } from '../../site/session'

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), db = database(c.env)
  const sort = sortOf(c.req.query('urut')), cursor = c.req.query('setelah')?.slice(0, 60) ?? null
  const [list, tags] = await Promise.all([
    forVisitors(session, `list:${sort}:${cursor}`, () => db.urunjawabQuestions(sort, cursor)), forVisitors(session, 'tags', () => db.urunjawabTags()),
  ])
  return page(c, session, { canonical: '/', noindex: cursor !== null }, <ListBody title="Semua pertanyaan" intro="Cari dulu, siapa tahu sudah terjawab. Kalau belum, tanyakan di sini."
    path="/" sort={sort} list={list} first={cursor === null} popular={popularOf(tags)} moreLink={list.next && `/?urut=${sort}&setelah=${encodeURIComponent(list.next)}`}
    empty={sort === 'belum' && tags.some(tag => tag.question_count > 0) ? <p>Semua pertanyaan di sini sudah punya jawaban.</p>
      : <><p>Belum ada pertanyaan. Jadilah yang pertama bertanya.</p><a class={PRIMARY} rel="nofollow" href="/tanya">Bertanya</a></>} />)
}

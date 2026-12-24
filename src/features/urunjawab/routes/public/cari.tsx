import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { page } from '../../site/Document'
import { ListBody, popularOf } from '../../site/list'
import { PRIMARY } from '../../site/parts'
import { forVisitors, sessionOf } from '../../site/session'
import { positiveId } from '../../contract'

export const GET: Handler<Env> = async c => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 150)
  if (!query) return c.redirect('/')
  const session = await sessionOf(c), db = database(c.env)
  const number = Math.min(positiveId(c.req.query('halaman')) ?? 1, 10)
  const [list, tags] = await Promise.all([
    forVisitors(session, `search:${number}:${query.toLowerCase()}`, () => db.urunjawabSearch(query, number)), forVisitors(session, 'tags', () => db.urunjawabTags()),
  ])
  const path = `/cari?q=${encodeURIComponent(query)}`
  return page(c, session, { title: `Hasil untuk "${query}"`, noindex: true, query }, <ListBody title={`Hasil untuk "${query}"`} intro="Dicari di judul, isi, dan jawaban." path={path} sort={null}
    list={list} first={number === 1} popular={popularOf(tags)} moreLink={list.next && `${path}&halaman=${list.next}`}
    empty={<><p>Tidak ada hasil untuk "{query}".</p><a class={PRIMARY} rel="nofollow" href={`/tanya?judul=${encodeURIComponent(query)}`}>Tanyakan ini</a></>} />)
}

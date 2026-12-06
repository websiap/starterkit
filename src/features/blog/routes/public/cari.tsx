import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { pageParam, publicCache } from '@/features/blog/public/http'
import { ListPage, SearchForm } from '@/features/blog/public/views'
import { setPageHead } from '@/project/page-head'

/** `/cari?q=`: full-text search over visible posts (SPEC §2). Not indexed by search engines; short shared cache. */
export const GET: Handler<Env> = async (c) => {
  const page = pageParam(c)
  if (page === null) return c.notFound()
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  const list = query ? await database(c.env).blogPublicSearch(query, page) : null
  if (list && page > list.pages) return c.notFound()
  setPageHead(c, { title: query ? `Hasil pencarian “${query}”` : 'Cari', noindex: true })
  publicCache(c)
  const path = `/cari?q=${encodeURIComponent(query)}`
  return c.render(<ListPage heading="Cari" list={list ?? { items: [], total: 0, page: 1, pages: 1, size: 0 }} path={path} settings={c.get('publicSettings')}
    intro={list ? `${list.total} artikel cocok dengan “${query}”.` : undefined}
    before={<SearchForm query={query} />} empty={query ? 'Tidak ada artikel yang cocok. Coba kata lain.' : 'Ketik kata yang dicari.'} />)
}

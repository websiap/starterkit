import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { publicCache } from '@/features/blog/public/http'
import { ArchivePage } from '@/features/blog/public/views'
import { absoluteUrl, setPageHead } from '@/project/page-head'

/** `/arsip`: every visible post, by year and month in `blog.timeZone`. */
export const GET: Handler<Env> = async (c) => {
  const posts = await database(c.env).blogPublicArchive()
  setPageHead(c, { title: 'Arsip', description: 'Semua artikel menurut bulan terbit.', canonical: absoluteUrl(c, '/arsip') })
  publicCache(c)
  return c.render(<ArchivePage posts={posts} settings={c.get('publicSettings')} />)
}

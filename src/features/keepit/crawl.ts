// The `crawl` job: what a link's page says about itself, stored with the bookmark. The page is read outside the lock
// (page.ts); what was read is stored only while the bookmark still has that address. Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import { objectKey } from './assets'
import { newId } from './ids'
import { queueJob } from './jobs'
import { readPage, type Page } from './page'
import { indexBookmark } from './search-index'

/** Has a link read again (or for the first time). `pending` until the job ends: the app asks again meanwhile. */
export function queueCrawl(sql: SqlStorage, bookmarkId: string) {
  sql.exec("UPDATE kp_links SET crawl_status = 'pending' WHERE bookmark_id = ?", bookmarkId)
  queueJob(sql, 'crawl', bookmarkId, Date.now())
}

/** Ends a crawl; what an earlier one found stays. */
function finish(sql: SqlStorage, bookmarkId: string, status: 'success' | 'failure') {
  sql.exec('UPDATE kp_links SET crawl_status = ?, crawled_at = ? WHERE bookmark_id = ?', status, new Date().toISOString(), bookmarkId)
  sql.exec("DELETE FROM kp_jobs WHERE kind = 'crawl' AND ref = ?", bookmarkId)
}

export const giveUp = (sql: SqlStorage, bookmarkId: string) => finish(sql, bookmarkId, 'failure')

type Link = { url: string; user_id: number }
const linkOf = (sql: SqlStorage, bookmarkId: string) => sql.exec<Link>('SELECT url, user_id FROM kp_links WHERE bookmark_id = ?', bookmarkId).toArray()[0]

type Banner = { id: string; type: string; size: number }

function store(sql: SqlStorage, bookmarkId: string, userId: number, { metadata }: Extract<Page, { ok: true }>, banner: Banner | null) {
  // A field the page does not have keeps its value: the user may have filled it in.
  sql.exec(`UPDATE kp_links SET title = coalesce(?, title), description = coalesce(?, description), author = coalesce(?, author), publisher = coalesce(?, publisher),
      date_published = coalesce(?, date_published), date_modified = coalesce(?, date_modified), image_url = ?, favicon = ? WHERE bookmark_id = ?`,
    metadata.title, metadata.description, metadata.author, metadata.publisher, metadata.datePublished, metadata.dateModified, metadata.imageUrl, metadata.favicon, bookmarkId)
  sql.exec("DELETE FROM kp_assets WHERE bookmark_id = ? AND type = 'bannerImage'", bookmarkId)
  if (banner) {
    sql.exec("INSERT INTO kp_assets (id, user_id, bookmark_id, type, content_type, size) VALUES (?, ?, ?, 'bannerImage', ?, ?)", banner.id, userId, bookmarkId, banner.type, banner.size)
  }
  finish(sql, bookmarkId, 'success')
  indexBookmark(sql, bookmarkId)
}

/** Reads one link. `retryMs`: when to try again if the site is not there now; null when this was the last try. */
export async function crawl(ctx: RpcContext, bookmarkId: string, retryMs: number | null) {
  const link = linkOf(ctx.sql, bookmarkId)
  if (!link) return
  const page = await readPage(link.url)
  let banner: Banner | null = null
  if (page.ok && page.image) {
    const { bytes, type } = page.image
    const id = newId()
    // Without the file, the app loads the picture from the website.
    banner = await ctx.env.FILES.put(objectKey(link.user_id, id), bytes, { httpMetadata: { contentType: type } }).then(() => ({ id, type, size: bytes.length }), () => null)
  }
  await ctx.write(() => ctx.storage.transactionSync(() => {
    const { sql } = ctx
    if (linkOf(sql, bookmarkId)?.url !== link.url) {
      // Deleted meanwhile, or given another address, which has a job of its own.
      if (banner) queueJob(sql, 'delete_object', objectKey(link.user_id, banner.id), 0)
    } else if (page.ok) store(sql, bookmarkId, link.user_id, page, banner)
    else if (page.retry && retryMs !== null) sql.exec("UPDATE kp_jobs SET run_at = ? WHERE kind = 'crawl' AND ref = ?", Date.now() + retryMs, bookmarkId)
    else giveUp(sql, bookmarkId)
  }))
}

// The `crawl` and `render` jobs: what a link's page says about itself, then its article, stored with the bookmark. The page is read
// outside the lock (page.ts, article.ts); what was read is stored only while the bookmark still has that address. The
// article comes last, after the link already counts as read: finding it takes computing time, and if Cloudflare stops the
// object there, the bookmark only lacks its reader view. Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import { dropAi, queueAi } from './ai'
import { readArticle, type Article } from './article'
import { objectKey } from './assets'
import { newId } from './ids'
import { queueJob } from './jobs'
import { readHtml, readPage, type ReadPage } from './page'
import { mayRender, renderPage } from './render'
import { indexBookmark } from './search-index'

/** Has a link read again (or for the first time). `pending` until the job ends: the app asks again meanwhile. */
export function queueCrawl(sql: SqlStorage, bookmarkId: string) {
  endJobs(sql, bookmarkId)
  // The model reads what comes now, not what was there.
  dropAi(sql, bookmarkId)
  sql.exec("UPDATE kp_links SET crawl_status = 'pending' WHERE bookmark_id = ?", bookmarkId)
  queueJob(sql, 'crawl', bookmarkId, Date.now())
}

/** An imported link that was not read yet. Links saved by hand are `pending` until they are. */
export const WAITING = "crawl_status = 'success' AND crawled_at IS NULL"
export const isWaiting = (sql: SqlStorage, bookmarkId: string) => sql.exec(`SELECT 1 FROM kp_links WHERE bookmark_id = ? AND ${WAITING}`, bookmarkId).toArray().length !== 0

/** Browsers are opened this far apart: the free plan takes one page every ten seconds. */
const RENDER_GAP_MS = 10_000

/** Has a link opened in a browser next, in place of the job that is done with it. */
function queueRender(sql: SqlStorage, bookmarkId: string) {
  const last = sql.exec<{ at: number | null }>("SELECT max(run_at) AS at FROM kp_jobs WHERE kind = 'render' AND attempts = 0").one().at
  endJobs(sql, bookmarkId)
  queueJob(sql, 'render', bookmarkId, Math.max(Date.now(), (last ?? 0) + RENDER_GAP_MS))
}

const endJobs = (sql: SqlStorage, bookmarkId: string) => sql.exec("DELETE FROM kp_jobs WHERE kind IN ('crawl', 'render') AND ref = ?", bookmarkId)

/** Ends reading a link; what an earlier time found stays. A link that was already read keeps its status. */
export function giveUp(sql: SqlStorage, bookmarkId: string) {
  sql.exec("UPDATE kp_links SET crawl_status = 'failure', crawled_at = ? WHERE bookmark_id = ? AND (crawl_status = 'pending' OR crawled_at IS NULL)", new Date().toISOString(), bookmarkId)
  endJobs(sql, bookmarkId)
}

type Link = { url: string; user_id: number }
const linkOf = (sql: SqlStorage, bookmarkId: string) => sql.exec<Link>('SELECT url, user_id FROM kp_links WHERE bookmark_id = ?', bookmarkId).toArray()[0]

type Banner = { id: string; type: string; size: number }

function store(sql: SqlStorage, bookmarkId: string, userId: number, { metadata }: ReadPage, banner: Banner | null) {
  // A field the page does not have keeps its value: the user may have filled it in.
  sql.exec(`UPDATE kp_links SET title = coalesce(?, title), description = coalesce(?, description), author = coalesce(?, author), publisher = coalesce(?, publisher),
      date_published = coalesce(?, date_published), date_modified = coalesce(?, date_modified), image_url = ?, favicon = ?,
      crawl_status = 'success', crawled_at = ? WHERE bookmark_id = ?`,
    metadata.title, metadata.description, metadata.author, metadata.publisher, metadata.datePublished, metadata.dateModified, metadata.imageUrl, metadata.favicon,
    new Date().toISOString(), bookmarkId)
  sql.exec("DELETE FROM kp_assets WHERE bookmark_id = ? AND type = 'bannerImage'", bookmarkId)
  if (banner) {
    sql.exec("INSERT INTO kp_assets (id, user_id, bookmark_id, type, content_type, size) VALUES (?, ?, ?, 'bannerImage', ?, ?)", banner.id, userId, bookmarkId, banner.type, banner.size)
  }
  indexBookmark(sql, bookmarkId)
}

/** Ends the job, and says whether it was still this one. An article found earlier stays when the page has none now: highlights are about it. */
function storeArticle(sql: SqlStorage, bookmarkId: string, article: Article | null): boolean {
  // Asked for again meanwhile: that job is a new one.
  if (sql.exec("SELECT 1 FROM kp_links WHERE bookmark_id = ? AND crawl_status = 'pending'", bookmarkId).toArray().length) return false
  endJobs(sql, bookmarkId)
  if (!article) return true
  sql.exec('INSERT INTO kp_articles (bookmark_id, html, text) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET html = excluded.html, text = excluded.text', bookmarkId, article.html, article.text)
  indexBookmark(sql, bookmarkId)
  return true
}

/**
 * Stores a page that was read: first what it says about itself, then its article. `current` tells whether the bookmark
 * still wants it: it may be gone meanwhile, or have another address with a job of its own. `next` runs when the page had
 * no article. `imported`: its turn came, nobody asked for it.
 */
async function finish(ctx: RpcContext, bookmarkId: string, userId: number, page: ReadPage, current: () => boolean, { imported = false, next = () => {} }: { imported?: boolean; next?: () => void } = {}) {
  const { sql } = ctx
  let banner: Banner | null = null
  if (page.image) {
    const { bytes, type } = page.image
    const id = newId()
    // Without the file, the app loads the picture from the website.
    banner = await ctx.env.FILES.put(objectKey(userId, id), bytes, { httpMetadata: { contentType: type } }).then(() => ({ id, type, size: bytes.length }), () => null)
  }
  await ctx.write(() => ctx.storage.transactionSync(() => {
    if (current()) {
      store(sql, bookmarkId, userId, page, banner)
      // Its job runs after this one, so with the article. An imported link waits for an admin (ai.ts, `ai_backlog`).
      if (!imported) queueAi(sql, bookmarkId)
    }
    else if (banner) queueJob(sql, 'delete_object', objectKey(userId, banner.id), 0)
  }))
  if (!current()) return
  const article = page.html === null ? null : readArticle(page.html, page.url)
  await ctx.write(() => ctx.storage.transactionSync(() => {
    if (current() && storeArticle(sql, bookmarkId, article) && !article) next()
  }))
}

/** Reads one link. `retryMs`: when to try again if the site is not there now; null when this was the last try. */
export async function crawl(ctx: RpcContext, bookmarkId: string, retryMs: number | null) {
  const { sql } = ctx
  const link = linkOf(sql, bookmarkId)
  if (!link) return
  // An import would use up the browser's day.
  const imported = isWaiting(sql, bookmarkId)
  const page = await readPage(link.url)
  const current = () => linkOf(sql, bookmarkId)?.url === link.url
  if (page.ok) return finish(ctx, bookmarkId, link.user_id, page, current, { imported, next: () => { if (page.empty && !imported && mayRender(sql)) queueRender(sql, bookmarkId) } })
  await ctx.write(() => ctx.storage.transactionSync(() => {
    if (!current()) return
    if (page.retry && retryMs !== null) sql.exec("UPDATE kp_jobs SET run_at = ? WHERE kind = 'crawl' AND ref = ?", Date.now() + retryMs, bookmarkId)
    else if ((page.retry || page.refused) && !imported && mayRender(sql)) queueRender(sql, bookmarkId)
    else giveUp(sql, bookmarkId)
  }))
}

/** Opens one link in a browser, after `crawl` could not read it. When this fails too, what `crawl` found stands. */
export async function render(ctx: RpcContext, bookmarkId: string) {
  const { sql } = ctx
  const link = linkOf(sql, bookmarkId)
  if (!link) return
  const rendered = await renderPage(ctx.env, link.url)
  // Without its job, the link was asked for again meanwhile: that reading counts.
  const current = () => linkOf(sql, bookmarkId)?.url === link.url && sql.exec("SELECT 1 FROM kp_jobs WHERE kind = 'render' AND ref = ? AND attempts > 0", bookmarkId).toArray().length !== 0
  if (rendered) return finish(ctx, bookmarkId, link.user_id, await readHtml(rendered.html, rendered.url), current)
  await ctx.write(() => { if (current()) giveUp(sql, bookmarkId) })
}

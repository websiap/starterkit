// Websites as knowledge for the AI (docs/feedback/PLAN.md, "Phase 5a"): a product's sites, their pages, and the crawl
// that reads them one page per `web_crawl` job step. Each step reads the site, fetches outside the lock (`crawl.ts`),
// then writes under it; a write of an older crawl (the site was deleted or its crawl restarted) changes nothing. A
// page's chunks (`fb_chunks`, `source = 'web'`) are written in the same write as the page. Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import { WEB_LIMITS, WEB_PAGE_STATUSES, type WebFailure, type WebHit, type WebPage, type WebPageStatus, type WebPageText, type WebSite } from './contract'
import { discover, fetchPage, htmlPage, pageText, robotsAllow, type Robots, type RobotsRule } from './crawl'
import { chunkArticle } from './help'
import { setSiteJob } from './jobs'
import { plainText } from './markdown'
import { ftsQuery, likePattern } from './search'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Fail = { error: WebFailure }

type SiteRow = {
  id: number; product_id: number; url: string; host: string; status: 'idle' | 'crawling'; crawl: number; robots: string | null; delay_ms: number
  page_count: number; error: string | null; crawled_at: number | null; next_crawl_at: number | null; created_at: number
}

const siteRow = (sql: SqlStorage, id: number, productId?: number) =>
  sql.exec<SiteRow>(`SELECT * FROM fb_web_sites WHERE id = ? ${productId === undefined ? '' : 'AND product_id = ?'}`, ...(productId === undefined ? [id] : [id, productId])).toArray()[0] ?? null

function toSite(sql: SqlStorage, row: SiteRow): WebSite {
  const progress = Object.fromEntries(WEB_PAGE_STATUSES.map(status => [status, 0])) as Record<WebPageStatus, number>
  for (const { status, n } of sql.exec<{ status: WebPageStatus; n: number }>('SELECT status, COUNT(*) AS n FROM fb_web_pages WHERE site_id = ? AND seen_crawl = ? GROUP BY status', row.id, row.crawl)) {
    progress[status] = n
  }
  const { crawl: _crawl, robots: _robots, delay_ms: _delay, ...site } = row
  return { ...site, progress }
}

const productExists = (sql: SqlStorage, productId: number) => sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length > 0

// ---- Sites (admins) ----

export function listSites(sql: SqlStorage, productId: number): WebSite[] | null {
  if (!productExists(sql, productId)) return null
  return sql.exec<SiteRow>('SELECT * FROM fb_web_sites WHERE product_id = ? ORDER BY id', productId).toArray().map(row => toSite(sql, row))
}

/** A new site, whose first crawl starts at once. */
export function addSite(storage: Storage, productId: number, site: { url: string; host: string }, now = Date.now()): WebSite | Fail {
  const { sql } = storage
  if (!productExists(sql, productId)) return { error: 'missing' }
  const count = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_web_sites WHERE product_id = ?', productId).one().n
  if (count >= WEB_LIMITS.sites) return { error: 'limit' }
  if (sql.exec('SELECT 1 FROM fb_web_sites WHERE product_id = ? AND url = ?', productId, site.url).toArray().length) return { error: 'exists' }
  return storage.transactionSync(() => {
    const { id } = sql.exec<{ id: number }>('INSERT INTO fb_web_sites (product_id, url, host, created_at) VALUES (?, ?, ?, ?) RETURNING id',
      productId, site.url, site.host, now).one()
    startCrawl(sql, id, now)
    return toSite(sql, siteRow(sql, id)!)
  })
}

/** "Baca ulang": starts a new crawl; a running one stops where it is (its pages count as not seen). */
export function crawlSite(storage: Storage, productId: number, id: number, now = Date.now()): WebSite | null {
  if (!siteRow(storage.sql, id, productId)) return null
  return storage.transactionSync(() => {
    startCrawl(storage.sql, id, now)
    return toSite(storage.sql, siteRow(storage.sql, id)!)
  })
}

/** Deletes a site with its pages, their chunks, and its job. */
export function deleteSite(storage: Storage, productId: number, id: number): boolean {
  const { sql } = storage
  if (!siteRow(sql, id, productId)) return false
  storage.transactionSync(() => {
    sql.exec("DELETE FROM fb_chunks WHERE source = 'web' AND source_id IN (SELECT id FROM fb_web_pages WHERE site_id = ?)", id)
    sql.exec('DELETE FROM fb_web_pages WHERE site_id = ?', id)
    sql.exec('DELETE FROM fb_web_sites WHERE id = ?', id)
    setSiteJob(sql, productId, id, null)
  })
  return true
}

/** A site's pages, problems first. Null when the site is not the product's. */
export function listPages(sql: SqlStorage, productId: number, siteId: number): WebPage[] | null {
  if (!siteRow(sql, siteId, productId)) return null
  return sql.exec<WebPage>(`SELECT id, url, title, status, error, fetched_at FROM fb_web_pages WHERE site_id = ?
    ORDER BY CASE status WHEN 'failed' THEN 0 WHEN 'skipped' THEN 1 WHEN 'done' THEN 2 ELSE 3 END, url`, siteId).toArray()
}

// ---- The crawl ----

/** Starts a crawl: the next number, robots.txt read again, the start page queued, the job due now. */
function startCrawl(sql: SqlStorage, id: number, now: number) {
  const site = sql.exec<{ product_id: number; url: string; crawl: number }>(`UPDATE fb_web_sites SET status = 'crawling', crawl = crawl + 1, robots = NULL,
    error = NULL, next_crawl_at = NULL WHERE id = ? RETURNING product_id, url, crawl`, id).one()
  sql.exec("DELETE FROM fb_web_pages WHERE site_id = ? AND status = 'queued' AND fetched_at IS NULL", id)
  enqueue(sql, id, site.product_id, site.crawl, [site.url])
  setSiteJob(sql, site.product_id, id, now)
}

/** Queues pages for this crawl, up to the cap; a page already read in an earlier crawl is queued again once. */
function enqueue(sql: SqlStorage, siteId: number, productId: number, crawl: number, urls: string[]) {
  let count = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_web_pages WHERE site_id = ? AND seen_crawl = ?', siteId, crawl).one().n
  for (const url of urls) {
    if (count >= WEB_LIMITS.pages) return
    count += sql.exec(`INSERT INTO fb_web_pages (site_id, product_id, url, seen_crawl) VALUES (?, ?, ?, ?)
      ON CONFLICT (site_id, url) DO UPDATE SET status = 'queued', seen_crawl = excluded.seen_crawl WHERE fb_web_pages.seen_crawl < excluded.seen_crawl
      RETURNING id`, siteId, productId, url, crawl).toArray().length
  }
}

/** The site when this crawl is still the running one, else null (the step's write is dropped). */
const runningSite = (sql: SqlStorage, id: number, crawl: number) => {
  const site = siteRow(sql, id)
  return site && site.status === 'crawling' && site.crawl === crawl ? site : null
}

const dropChunks = (sql: SqlStorage, pageId: number) => sql.exec("DELETE FROM fb_chunks WHERE source = 'web' AND source_id = ?", pageId)

type PageResult =
  | { status: 'done'; title: string; text: string; hash: string; links: string[] }
  | { status: 'skipped' | 'failed'; error: string; links: string[] }

/** Reads one page within robots.txt and the limits. Never throws. */
async function readPage(url: string, host: string, rules: RobotsRule[]): Promise<PageResult> {
  if (!robotsAllow(rules, url)) return { status: 'skipped', error: 'Dilarang oleh robots.txt.', links: [] }
  const fetched = await fetchPage(url, host)
  if (!fetched.ok) return { status: fetched.skip ? 'skipped' : 'failed', error: fetched.error, links: [] }
  if (!htmlPage(fetched)) return { status: 'skipped', error: 'Bukan halaman HTML.', links: [] }
  const page = await pageText(fetched.body, fetched.url, host)
  if (page.noindex) return { status: 'skipped', error: 'Halaman meminta tidak diindeks (noindex).', links: page.links }
  if (!page.text) return { status: 'skipped', error: 'Halaman tanpa teks.', links: page.links }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${page.title}\n${page.text}`))
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return { status: 'done', title: page.title, text: page.text, hash, links: page.links }
}

/** Saves what a page step read: the page, its chunks when its text changed, and the links it found. */
function savePage(storage: Storage, siteId: number, crawl: number, pageId: number, result: PageResult, now: number) {
  const { sql } = storage
  const site = runningSite(sql, siteId, crawl)
  const page = site && sql.exec<{ hash: string }>('SELECT hash FROM fb_web_pages WHERE id = ? AND site_id = ?', pageId, siteId).toArray()[0]
  if (!site || !page) return
  storage.transactionSync(() => {
    let saved = result
    if (result.status === 'done') {
      const twin = sql.exec<{ url: string }>("SELECT url FROM fb_web_pages WHERE site_id = ? AND seen_crawl = ? AND status = 'done' AND hash = ? AND id != ?",
        siteId, crawl, result.hash, pageId).toArray()[0]
      if (twin) saved = { status: 'skipped', error: `Isinya sama dengan ${twin.url}.`, links: result.links }
    }
    if (saved.status === 'done') {
      if (saved.hash !== page.hash) {
        dropChunks(sql, pageId)
        chunkArticle(saved.title, saved.text).forEach((chunk, index) => sql.exec(`INSERT INTO fb_chunks (product_id, source, source_id, heading, text, position)
          VALUES (?, 'web', ?, ?, ?, ?)`, site.product_id, pageId, chunk.heading, chunk.text, index + 1))
      }
      sql.exec("UPDATE fb_web_pages SET status = 'done', title = ?, hash = ?, error = NULL, fetched_at = ? WHERE id = ?", saved.title, saved.hash, now, pageId)
    } else {
      dropChunks(sql, pageId)
      sql.exec("UPDATE fb_web_pages SET status = ?, hash = '', error = ?, fetched_at = ? WHERE id = ?", saved.status, saved.error, now, pageId)
    }
    enqueue(sql, siteId, site.product_id, crawl, result.links)
    setSiteJob(sql, site.product_id, siteId, now + site.delay_ms)
  })
}

/** Saves robots.txt and the sitemaps' pages, the crawl's first step. */
function saveDiscovery(storage: Storage, siteId: number, crawl: number, found: { robots: Robots; urls: string[] }, now: number) {
  const site = runningSite(storage.sql, siteId, crawl)
  if (!site) return
  const delay = Math.min(Math.max(found.robots.delayMs ?? WEB_LIMITS.delayMs, WEB_LIMITS.delayMs), WEB_LIMITS.maxDelayMs)
  storage.transactionSync(() => {
    storage.sql.exec('UPDATE fb_web_sites SET robots = ?, delay_ms = ? WHERE id = ?', JSON.stringify(found.robots.rules), delay, siteId)
    enqueue(storage.sql, siteId, site.product_id, crawl, found.urls)
    setSiteJob(storage.sql, site.product_id, siteId, now)
  })
}

/** Ends a crawl: pages it did not see go with their chunks; the next crawl is due a week later. */
function finishCrawl(storage: Storage, siteId: number, crawl: number, now: number) {
  const { sql } = storage
  const site = runningSite(sql, siteId, crawl)
  if (!site) return
  storage.transactionSync(() => {
    sql.exec("DELETE FROM fb_chunks WHERE source = 'web' AND source_id IN (SELECT id FROM fb_web_pages WHERE site_id = ? AND seen_crawl < ?)", siteId, crawl)
    sql.exec('DELETE FROM fb_web_pages WHERE site_id = ? AND seen_crawl < ?', siteId, crawl)
    const done = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM fb_web_pages WHERE site_id = ? AND status = 'done'", siteId).one().n
    const first = done ? null : sql.exec<{ error: string | null }>('SELECT error FROM fb_web_pages WHERE site_id = ? ORDER BY id LIMIT 1', siteId).toArray()[0]?.error
    const next = now + WEB_LIMITS.recrawlMs
    sql.exec("UPDATE fb_web_sites SET status = 'idle', page_count = ?, error = ?, crawled_at = ?, next_crawl_at = ? WHERE id = ?",
      done, done ? null : first ?? 'Tidak ada halaman yang bisa dibaca.', now, next, siteId)
    setSiteJob(sql, site.product_id, siteId, next)
  })
}

/**
 * One `web_crawl` job step (the alarm): a due weekly crawl starts; a new crawl reads robots.txt and the sitemaps;
 * then each step reads the next queued page; with none left the crawl ends.
 */
export async function crawlStep(ctx: RpcContext, { site: siteId }: { site: number }) {
  const site = siteRow(ctx.sql, siteId)
  if (!site) {
    await ctx.write(() => ctx.sql.exec("DELETE FROM fb_jobs WHERE kind = 'web_crawl' AND json_extract(payload, '$.site') = ?", siteId))
    return
  }
  if (site.status === 'idle') {
    await ctx.write(() => ctx.storage.transactionSync(() => {
      if (siteRow(ctx.sql, siteId)?.status === 'idle') startCrawl(ctx.sql, siteId, Date.now())
    }))
    return
  }
  if (site.robots === null) {
    const found = await discover(site.url, site.host)
    await ctx.write(() => saveDiscovery(ctx.storage, siteId, site.crawl, found, Date.now()))
    return
  }
  const page = ctx.sql.exec<{ id: number; url: string }>("SELECT id, url FROM fb_web_pages WHERE site_id = ? AND seen_crawl = ? AND status = 'queued' ORDER BY id LIMIT 1",
    siteId, site.crawl).toArray()[0]
  if (!page) {
    await ctx.write(() => finishCrawl(ctx.storage, siteId, site.crawl, Date.now()))
    return
  }
  const result = await readPage(page.url, site.host, JSON.parse(site.robots) as RobotsRule[])
  await ctx.write(() => savePage(ctx.storage, siteId, site.crawl, page.id, result, Date.now()))
}

// ---- The agent ----

type HitRow = WebHit & { chunk_id: number }

/** Searches the product's website pages (the AI's `search_help`), one hit per page, best first. */
export function searchWeb(sql: SqlStorage, productId: number, query: string, limit: number = WEB_LIMITS.results): WebHit[] {
  const trimmed = query.trim().slice(0, 100)
  if (!trimmed || !sql.exec('SELECT 1 FROM fb_products WHERE id = ? AND archived_at IS NULL', productId).toArray().length) return []
  const select = (match: string) => sql.exec<HitRow>(`SELECT ch.id AS chunk_id, p.id AS page_id, p.url, p.title, ch.heading,
      snippet(fb_chunks_fts, 1, '', '', '…', 24) AS excerpt
    FROM fb_chunks_fts f JOIN fb_chunks ch ON ch.id = f.rowid JOIN fb_web_pages p ON p.id = ch.source_id AND ch.source = 'web'
    WHERE fb_chunks_fts MATCH ? AND f.product_id = ? AND ch.product_id = ? AND p.product_id = ?
    ORDER BY bm25(fb_chunks_fts, 3.0, 1.0) LIMIT ?`, match, productId, productId, productId, limit * 4).toArray()
  const all = ftsQuery(trimmed)
  let rows: HitRow[]
  if (all) {
    rows = select(all)
    const any = ftsQuery(trimmed, true)
    if (!rows.length && any && any !== all) rows = select(any)
  } else {
    rows = sql.exec<HitRow>(`SELECT 0 AS chunk_id, id AS page_id, url, title, title AS heading, '' AS excerpt FROM fb_web_pages
      WHERE product_id = ? AND hash != '' AND title LIKE ? ESCAPE '\\' ORDER BY id LIMIT ?`, productId, likePattern(trimmed), limit).toArray()
  }
  const seen = new Set<number>()
  const hits: WebHit[] = []
  for (const { chunk_id: _chunk, ...row } of rows) {
    if (seen.has(row.page_id)) continue
    seen.add(row.page_id)
    hits.push({ ...row, excerpt: plainText(row.excerpt, 240) })
    if (hits.length === limit) break
  }
  return hits
}

/** A page's text for the agent, rebuilt from its chunks; null when it has none or is not the product's. */
export function webPage(sql: SqlStorage, productId: number, id: number): WebPageText | null {
  const page = sql.exec<{ id: number; url: string; title: string }>(`SELECT p.id, p.url, p.title FROM fb_web_pages p JOIN fb_products pr ON pr.id = p.product_id
    WHERE p.id = ? AND p.product_id = ? AND pr.archived_at IS NULL`, id, productId).toArray()[0]
  if (!page) return null
  const chunks = sql.exec<{ heading: string; text: string }>("SELECT heading, text FROM fb_chunks WHERE product_id = ? AND source = 'web' AND source_id = ? ORDER BY position",
    productId, id).toArray()
  if (!chunks.length) return null
  let heading = page.title
  const parts: string[] = []
  for (const chunk of chunks) {
    if (chunk.heading !== heading) parts.push(`## ${chunk.heading.slice(page.title.length + 3) || chunk.heading}`)
    heading = chunk.heading
    parts.push(chunk.text)
  }
  return { ...page, text: parts.join('\n\n') }
}

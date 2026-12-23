// Sending an article (SPEC section 15, "Sending" and "Results"): one job per site on the queue of sites/jobs.ts, and a check
// that only reads when a site gave no answer. Runs inside the Db Durable Object.
import type { RpcContext } from '@/server/plugin'
import { ARTICLES_MIN, compareVersions, SITE_LIMITS, SITE_MESSAGES, type Actor, type SiteStatus } from '@/features/sites/contract'
import { sha256 } from '@/features/sites/http'
import { enqueueJob, type JobKind, type JobRow } from '@/features/sites/jobs'
import { signingKey } from '@/features/sites/keys'
import { liveCall } from '@/features/sites/live'
import { callSite, type CallResult } from '@/features/sites/remote'
import { canManage, logActivity } from '@/features/sites/store'
import { restoreActive } from '@/features/sitebackup/restore'
import {
  ARTICLE_MESSAGES, sendProblem,
  type Publication, type PublicationStatus, type SendAs, type SendInput, type SendOptions, type SendTarget,
} from './article'
import { getArticle, publicationsOf, type PublicationRow } from './articles'
import { blocksOf } from './blocks'
import type { PostTerm } from './contract'

const OPTIONS_TIMEOUT_MS = 30_000
const FIND_TIMEOUT_MS = 30_000
/** Making the post, fetching the image, and its smaller sizes; a site's plugins may add to it. */
const SEND_TIMEOUT_MS = 120_000
/** An image token's life, and after how long a send without an answer is looked up, how often. */
const TOKEN_MS = 15 * 60_000
const CHECK_AFTER_MS = 60_000
const CHECKS = 3
/** Below the 64 KB the connector takes for a command, with room for its envelope. */
const COMMAND_BYTES = 64_000

const iso = (ms: number) => new Date(ms).toISOString()
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const randomHex = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)))
function base64(text: string): string {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

type SiteRow = { id: number; name: string; url: string | null; ajax_url: string | null; status: SiteStatus; error: string | null; login_user: string | null; public_key: string; private_key_enc: string; connector: string | null }
const SITES = `SELECT s.id, s.name, s.url, s.ajax_url, s.status, s.error, s.login_user, s.public_key, s.private_key_enc, json_extract(n.data, '$.connector') AS connector
  FROM sit_sites s LEFT JOIN sit_snapshots n ON n.site_id = s.id`
const siteRow = (sql: SqlStorage, id: number) => sql.exec<SiteRow>(`${SITES} WHERE s.id = ?`, id).toArray()[0] ?? null

/** Why a site cannot take an article now, or null. */
function siteProblem(sql: SqlStorage, site: SiteRow): string | null {
  if (site.status === 'paused') return SITE_MESSAGES.paused
  if (site.status === 'error') return `Bermasalah: ${site.error ?? SITE_MESSAGES.notConnected}`
  if (site.status !== 'connected' || !site.ajax_url) return SITE_MESSAGES.notConnected
  if (!site.connector) return SITE_MESSAGES.badState
  if (compareVersions(site.connector, ARTICLES_MIN) < 0) return `Connector ${site.connector} belum bisa menerima tulisan. Perbarui dulu di Pembaruan.`
  if (!site.login_user) return SITE_MESSAGES.noLoginUser
  return restoreActive(sql, site.id) ? ARTICLE_MESSAGES.restoring : null
}
/** Why an article cannot go to a site it was sent to before; a failed send may be repeated. */
const sentProblem = (status: PublicationStatus | undefined) => !status || status === 'failed' ? null : status === 'sent' ? ARTICLE_MESSAGES.alreadySent : ARTICLE_MESSAGES.alreadyOpen

/** Every site, for the send dialog, by name. */
export function sendTargets(sql: SqlStorage, actor: Actor, articleId: number): SendTarget[] | null {
  if (!getArticle(sql, actor, articleId)) return null
  const before = new Map(publicationsOf(sql, articleId).map(row => [row.site_id, row.status]))
  return sql.exec<SiteRow>(`${SITES} ORDER BY s.name COLLATE NOCASE, s.id`).toArray().map(site => ({
    id: site.id, name: site.name, url: site.url, failed: before.get(site.id) === 'failed', problem: sentProblem(before.get(site.id)) ?? siteProblem(sql, site),
  }))
}

const terms = (value: unknown, max: number): PostTerm[] | null => {
  if (!Array.isArray(value) || value.length > max) return null
  const list = value.map((item: Record<string, unknown> | null) => Number.isSafeInteger(item?.id) && (item!.id as number) > 0 && typeof item!.name === 'string'
    ? { id: item!.id as number, name: item!.name.slice(0, 200) } : null)
  return list.includes(null) ? null : list as PostTerm[]
}

/**
 * What the dialog offers for one site, asked of the site: its authors, and the choices to start from. Those are the failed
 * send's of this article, else the last article's sent there, else the site's defaults. Not logged.
 */
export async function sendOptions(ctx: RpcContext, actor: Actor, articleId: number, siteId: number): Promise<SendOptions | { error: string } | null> {
  const ready = await ctx.write((): { user: string; before: PublicationRow | null; failed: boolean } | { error: string } | null => {
    if (!getArticle(ctx.sql, actor, articleId)) return null
    const site = siteRow(ctx.sql, siteId)
    if (!site) return null
    const own = publicationsOf(ctx.sql, articleId).find(row => row.site_id === siteId)
    const problem = sentProblem(own?.status) ?? siteProblem(ctx.sql, site)
    if (problem) return { error: problem }
    const before = own ?? ctx.sql.exec<PublicationRow>('SELECT * FROM pst_publications WHERE site_id = ? ORDER BY updated_at DESC LIMIT 1', siteId).toArray()[0] ?? null
    return { user: site.login_user!, before, failed: !!own }
  })
  if (!ready || 'error' in ready) return ready
  const { user, before, failed } = ready
  const live = await liveCall(ctx, actor, siteId, 'article_options', {
    user, author: before ? (JSON.parse(before.author) as PostTerm).id : 0, categories: before ? (JSON.parse(before.categories) as PostTerm[]).map(term => term.id) : [],
  }, OPTIONS_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  if (!live.result.ok) return { error: live.result.error }
  const { body } = live.result
  const authors = terms(body.authors, 202), categories = terms(body.categories, 100)
  if (!authors || !categories || typeof body.timezone !== 'string' || body.timezone.length > 60) return { error: SITE_MESSAGES.badState }
  return {
    authors, author: authors.find(author => author.id === body.author) ?? null, categories, timezone: body.timezone, cron_late: body.cron_late === true,
    as: before?.send_as ?? 'publish', at: failed ? before!.send_at : null,
  }
}

/** Kirim and Kirim ulang: queues one send per site. Every rule is checked before the first is queued. Runs inside a write. */
export function sendArticle(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, articleId: number, input: SendInput): { queued: number } | { error: string } | null {
  const article = getArticle(sql, actor, articleId)
  if (!article) return null
  const problem = sendProblem(article)
  if (problem) return { error: problem }
  const before = new Map(publicationsOf(sql, articleId).map(row => [row.site_id, row]))
  const sites: SiteRow[] = []
  for (const choice of input.sites) {
    const site = siteRow(sql, choice.site)
    if (!site) return { error: SITE_MESSAGES.notFound }
    const why = sentProblem(before.get(site.id)?.status) ?? siteProblem(sql, site)
    if (why) return { error: `${site.name}: ${why}` }
    sites.push(site)
  }
  const now = iso(Date.now())
  input.sites.forEach((choice, index) => {
    const site = sites[index]
    const job = enqueueJob(sql, storage, { siteId: site.id, kind: 'article_send', payload: { article: articleId }, createdBy: actor.id })
    sql.exec(`INSERT INTO pst_publications (article_id, site_id, site_name, key, author, categories, send_as, send_at, status, job_id, actor, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)
      ON CONFLICT (article_id, site_id) DO UPDATE SET site_name = excluded.site_name, author = excluded.author, categories = excluded.categories, send_as = excluded.send_as,
        send_at = excluded.send_at, status = 'queued', message = '', post_id = NULL, link = NULL, checks = 0, job_id = excluded.job_id, actor = excluded.actor, updated_at = excluded.updated_at`,
    articleId, site.id, site.name, randomHex(16), JSON.stringify(choice.author), JSON.stringify(choice.categories), choice.as, choice.as === 'future' ? input.at : null, job, actor.name, now)
  })
  sql.exec('UPDATE pst_articles SET updated_at = ? WHERE id = ?', now, articleId)
  return { queued: sites.length }
}

type OpenRow = PublicationRow & { title: string }
/** The publication a job is about, with the article's title. Null when the article was deleted meanwhile. */
const publicationOfJob = (sql: SqlStorage, job: JobRow): OpenRow | null => sql.exec<OpenRow>(
  'SELECT p.*, a.title FROM pst_publications p JOIN pst_articles a ON a.id = p.article_id WHERE p.article_id = ? AND p.site_id = ? AND p.job_id = ?',
  (JSON.parse(job.payload) as { article: number }).article, job.site_id, job.id).toArray()[0] ?? null

type Found = { id: number; status: string; link: string | null }
/** The post in the connector's answer; undefined when the answer is not one. */
function foundPost(body: Record<string, unknown>): Found | null | undefined {
  if (body.post === null) return null
  const post = body.post as Record<string, unknown> | undefined
  if (!post || typeof post !== 'object' || !Number.isSafeInteger(post.id) || (post.id as number) < 1 || typeof post.status !== 'string') return undefined
  // The link becomes an href: a web address only.
  return { id: post.id as number, status: post.status, link: typeof post.link === 'string' && post.link.length <= 2000 && /^https?:\/\//i.test(post.link) ? post.link : null }
}

/** Records how a send ended, and logs it under the name of who sent it. Runs inside a write. */
function settle(sql: SqlStorage, row: OpenRow, result: { status: 'sent'; post: Found } | { status: 'failed' | 'unknown'; message: string }, note = '') {
  const message = result.status !== 'sent' ? result.message : result.post.status === 'trash' ? ARTICLE_MESSAGES.inTrash : ''
  const post = result.status === 'sent' ? result.post : null
  sql.exec('UPDATE pst_publications SET status = ?, message = ?, post_id = ?, link = ?, token_hash = NULL, token_expires_at = NULL, updated_at = ? WHERE id = ?',
    result.status, message, post?.id ?? null, post?.link ?? null, iso(Date.now()), row.id)
  const site = row.site_id === null ? null : { id: row.site_id, name: row.site_name }
  logActivity(sql, { name: row.actor }, site, 'Kirim tulisan', result.status === 'sent' ? 'berhasil' : result.status === 'failed' ? 'gagal' : 'tidak diketahui',
    row.title.slice(0, SITE_LIMITS.component), [note, message].filter(Boolean).join(' '))
}

/** Asks the site in a minute whether the post is there. Runs inside a write. */
function checkLater(sql: SqlStorage, storage: DurableObjectStorage, row: Pick<OpenRow, 'id' | 'article_id' | 'site_id'>) {
  if (row.site_id === null || !sql.exec('SELECT 1 FROM sit_sites WHERE id = ?', row.site_id).toArray().length) return
  const job = enqueueJob(sql, storage, { siteId: row.site_id, kind: 'article_check', payload: { article: row.article_id }, runAt: Date.now() + CHECK_AFTER_MS })
  sql.exec('UPDATE pst_publications SET job_id = ? WHERE id = ?', job, row.id)
}

/** A send without an answer: never repeated by itself, only looked up. */
function lost(sql: SqlStorage, storage: DurableObjectStorage, row: OpenRow) {
  settle(sql, row, { status: 'unknown', message: ARTICLE_MESSAGES.lost })
  checkLater(sql, storage, row)
}

async function sendJob(ctx: RpcContext, job: JobRow) {
  const token = randomHex(32), hash = await sha256(token)
  const ready = await ctx.write(() => {
    const row = publicationOfJob(ctx.sql, job)
    if (!row || row.status !== 'queued') return null
    const site = siteRow(ctx.sql, job.site_id)
    const article = getArticle(ctx.sql, null, row.article_id)
    const error = !site || !article ? SITE_MESSAGES.notFound : siteProblem(ctx.sql, site) ?? sendProblem(article)
    const image = article?.image ?? null
    const args = error || !site || !article ? null : {
      user: site.login_user, key: row.key, title: article.title, content: base64(blocksOf(article.doc)), excerpt: article.excerpt, tags: article.tags,
      author: (JSON.parse(row.author) as PostTerm).id, categories: (JSON.parse(row.categories) as PostTerm[]).map(term => term.id),
      status: row.send_as satisfies SendAs, at: row.send_at && Math.floor(Date.parse(row.send_at) / 1000),
      image: image && { id: row.id, token, bytes: image.bytes, sha256: image.sha256, alt: article.alt },
    }
    const refused = error ?? (new TextEncoder().encode(JSON.stringify(args)).length > COMMAND_BYTES ? ARTICLE_MESSAGES.tooLong : null)
    if (refused || !args) {
      settle(ctx.sql, row, { status: 'failed', message: refused ?? SITE_MESSAGES.notFound })
      return { error: refused }
    }
    ctx.sql.exec("UPDATE pst_publications SET status = 'running', token_hash = ?, token_expires_at = ? WHERE id = ?", image && hash, image && iso(Date.now() + TOKEN_MS), row.id)
    return { row, site: site!, args }
  })
  if (!ready) return { status: 'done' as const, result: {} }
  if ('error' in ready) return { status: 'failed' as const, result: { error: ready.error } }
  const { row, site, args } = ready
  const key = await signingKey(ctx.env.SETTINGS_KEY, site.public_key, site.private_key_enc)
  const result = await callSite(site.ajax_url!, site.id, key, 'article_create', args, SEND_TIMEOUT_MS)
  return ctx.write(() => {
    const post = result.ok ? foundPost(result.body) : null
    if (post) {
      settle(ctx.sql, row, { status: 'sent', post })
      return { status: 'done' as const, result: {} }
    }
    // The connector's `busy`: another try for this key is still at work, and will decide.
    if (result.ok || result.uncertain || result.code === 'busy') {
      lost(ctx.sql, ctx.storage, row)
      return { status: 'unknown' as const, result: { error: ARTICLE_MESSAGES.lost } }
    }
    settle(ctx.sql, row, { status: 'failed', message: result.error })
    return { status: 'failed' as const, result: { error: result.error } }
  })
}

/** What a look-up says: the post, that there is none (certain, so the send failed), or nothing. */
function settleCheck(sql: SqlStorage, row: OpenRow, result: CallResult): { settled: boolean; error: string } {
  const post = result.ok ? foundPost(result.body) : undefined
  if (post === undefined) return { settled: false, error: result.ok ? SITE_MESSAGES.badState : result.error }
  if (post) settle(sql, row, { status: 'sent', post }, 'Pos ditemukan di situs.')
  else settle(sql, row, { status: 'failed', message: ARTICLE_MESSAGES.absent })
  return { settled: true, error: '' }
}

/** Counts a look-up without an answer: three at most, then it is left to Periksa lagi. */
function checkAgain(sql: SqlStorage, storage: DurableObjectStorage, row: OpenRow) {
  const last = row.checks + 1 >= CHECKS
  sql.exec('UPDATE pst_publications SET checks = checks + 1, message = ? WHERE id = ?', last ? ARTICLE_MESSAGES.lostForGood : row.message, row.id)
  if (!last) checkLater(sql, storage, row)
}

async function checkJob(ctx: RpcContext, job: JobRow) {
  const ready = await ctx.write(() => {
    const row = publicationOfJob(ctx.sql, job), site = siteRow(ctx.sql, job.site_id)
    return row?.status === 'unknown' && site?.ajax_url ? { row, site } : null
  })
  if (!ready) return { status: 'done' as const, result: {} }
  const { row, site } = ready
  const key = await signingKey(ctx.env.SETTINGS_KEY, site.public_key, site.private_key_enc)
  const result = await callSite(site.ajax_url!, site.id, key, 'article_find', { key: row.key }, FIND_TIMEOUT_MS)
  return ctx.write(() => {
    // Periksa lagi may have settled it meanwhile.
    if (publicationOfJob(ctx.sql, job)?.status !== 'unknown') return { status: 'done' as const, result: {} }
    const { settled, error } = settleCheck(ctx.sql, row, result)
    if (settled) return { status: 'done' as const, result: {} }
    checkAgain(ctx.sql, ctx.storage, row)
    return { status: 'failed' as const, result: { error } }
  })
}

/** Periksa lagi: the same look-up, waited for. */
export async function checkPublication(ctx: RpcContext, actor: Actor, articleId: number, siteId: number): Promise<Pick<Publication, 'status' | 'message'> | { error: string } | null> {
  const read = (): OpenRow | null => {
    const article = getArticle(ctx.sql, actor, articleId), row = article && publicationsOf(ctx.sql, articleId).find(p => p.site_id === siteId)
    return row ? { ...row, title: article.title } : null
  }
  const row = await ctx.write(read)
  if (!row) return null
  if (row.status !== 'unknown') return { error: ARTICLE_MESSAGES.notUnknown }
  const live = await liveCall(ctx, actor, siteId, 'article_find', { key: row.key }, FIND_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  return ctx.write(() => {
    // The queue's own look-up may have settled it meanwhile.
    const now = read()
    if (now?.status !== 'unknown') return now && { status: now.status, message: now.message }
    const { settled, error } = settleCheck(ctx.sql, now, live.result)
    if (!settled) return { status: 'unknown', message: error }
    const { status, message } = read()!
    return { status, message }
  })
}

/** The image of a running send, for the connector that has its token; null for anyone else, and once the send is over. */
export function imageForSite(sql: SqlStorage, publicationId: number, hash: string): ArrayBuffer | null {
  return sql.exec<{ data: ArrayBuffer }>(`SELECT i.data FROM pst_publications p JOIN pst_images i ON i.article_id = p.article_id
    WHERE p.id = ? AND p.token_hash = ? AND p.token_expires_at > ? AND p.status = 'running'`, publicationId, hash, iso(Date.now())).toArray()[0]?.data ?? null
}

/** For the queue (`KINDS` in sites/server.ts). */
export const SEND_KIND: JobKind = {
  requests: 1, changes: true, run: sendJob,
  timedOut: (sql, storage, job) => { const row = publicationOfJob(sql, job); if (row?.status === 'running' || row?.status === 'queued') lost(sql, storage, row) },
}
export const CHECK_KIND: JobKind = {
  requests: 1, changes: false, run: checkJob,
  timedOut: (sql, storage, job) => { const row = publicationOfJob(sql, job); if (row?.status === 'unknown') checkAgain(sql, storage, row) },
}

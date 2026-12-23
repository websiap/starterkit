// Tulisan (SPEC section 15): the articles written here, their images, and where each was sent. Runs inside the Db Durable Object.
import type { Actor } from '@/features/sites/contract'
import { canManage, logActivity } from '@/features/sites/store'
import {
  ARTICLE_LIMITS, ARTICLE_MESSAGES, articleState, isLocked,
  type Article, type ArticleImage, type ArticleInput, type ArticleList, type Publication, type PublicationStatus,
} from './article'

type ArticleRow = {
  id: number; version: number; title: string; doc: string; excerpt: string; tags: string; alt: string
  image_bytes: number | null; image_sha256: string | null; has_image: number; created_at: string; updated_at: string
}
export type PublicationRow = {
  id: number; article_id: number; site_id: number | null; site_name: string; key: string; status: PublicationStatus; message: string
  send_as: Publication['as']; send_at: string | null; author: string; categories: string; post_id: number | null; link: string | null
  checks: number; actor: string; updated_at: string
}

const now = () => new Date().toISOString()
const HAS_IMAGE = 'EXISTS (SELECT 1 FROM pst_images i WHERE i.article_id = a.id) AS has_image'
const imageOf = (row: Pick<ArticleRow, 'image_bytes' | 'image_sha256' | 'has_image'>): ArticleImage | null =>
  row.image_sha256 === null ? null : { bytes: row.image_bytes ?? 0, sha256: row.image_sha256, missing: !row.has_image }

const GONE = 'Situs sudah dihapus dari dashboard.', STOPPED = 'Pengiriman berhenti sebelum selesai.'
/**
 * Publications as they really stand. A send lives in the job queue, which ends jobs without telling this table (a paused site's,
 * a removed site's): one that waits without a waiting job has failed, one that ran without a running job has no known end.
 */
const PUBLICATIONS = `SELECT p.id, p.article_id, p.site_id, p.site_name, p.key, p.send_as, p.send_at, p.author, p.categories, p.post_id, p.link, p.checks, p.actor, p.updated_at,
    CASE WHEN p.status = 'queued' AND j.status IS NOT 'queued' AND j.status IS NOT 'running' THEN 'failed'
      WHEN p.status = 'running' AND j.status IS NOT 'running' THEN 'unknown' ELSE p.status END AS status,
    CASE WHEN p.status IN ('queued', 'running') AND p.site_id IS NULL THEN '${GONE}'
      WHEN p.status IN ('queued', 'running') AND j.status IS NOT 'queued' AND j.status IS NOT 'running' THEN coalesce(json_extract(j.result, '$.error'), '${STOPPED}')
      ELSE p.message END AS message
  FROM pst_publications p LEFT JOIN sit_jobs j ON j.id = p.job_id`
/** An article's publications in the order they were first sent, or those of every article (`null`). */
export const publicationsOf = (sql: SqlStorage, articleId: number | null): PublicationRow[] => articleId === null
  ? sql.exec<PublicationRow>(`${PUBLICATIONS} ORDER BY p.id`).toArray()
  : sql.exec<PublicationRow>(`${PUBLICATIONS} WHERE p.article_id = ? ORDER BY p.id`, articleId).toArray()

const asPublication = (row: PublicationRow): Publication => ({
  id: row.id, site_id: row.site_id, site_name: row.site_name, status: row.status, message: row.message, as: row.send_as, at: row.send_at,
  author: JSON.parse(row.author), categories: JSON.parse(row.categories), post_id: row.post_id, link: row.link, updated_at: row.updated_at,
})

const imageBytes = (sql: SqlStorage) => sql.exec<{ n: number }>('SELECT coalesce(sum(image_bytes), 0) AS n FROM pst_articles').one().n

export function listArticles(sql: SqlStorage, actor: Actor): ArticleList | null {
  if (!canManage(actor)) return null
  const publications = Map.groupBy(publicationsOf(sql, null), row => row.article_id)
  const rows = sql.exec<ArticleRow>(`SELECT a.id, a.title, a.image_bytes, a.image_sha256, a.updated_at, ${HAS_IMAGE} FROM pst_articles a ORDER BY a.updated_at DESC, a.id DESC`).toArray()
  return {
    articles: rows.map(row => ({
      id: row.id, title: row.title, image: imageOf(row), updated_at: row.updated_at,
      publications: (publications.get(row.id) ?? []).map(({ site_name, status }) => ({ site_name, status })),
    })),
    image_bytes: rows.reduce((sum, row) => sum + (row.image_bytes ?? 0), 0),
  }
}

const articleRow = (sql: SqlStorage, actor: Actor | null, id: number) => !canManage(actor) ? null
  : sql.exec<ArticleRow>(`SELECT a.*, ${HAS_IMAGE} FROM pst_articles a WHERE a.id = ?`, id).toArray()[0] ?? null

/** An article with its results. `actor` null is the queue itself. */
export function getArticle(sql: SqlStorage, actor: Actor | null, id: number): Article | null {
  const row = articleRow(sql, actor, id)
  return row && {
    id: row.id, version: row.version, title: row.title, doc: JSON.parse(row.doc), excerpt: row.excerpt, tags: JSON.parse(row.tags), alt: row.alt,
    image: imageOf(row), created_at: row.created_at, updated_at: row.updated_at, publications: publicationsOf(sql, id).map(asPublication),
  }
}

export function createArticle(sql: SqlStorage, actor: Actor): { id: number } | null {
  return canManage(actor) ? sql.exec<{ id: number }>('INSERT INTO pst_articles DEFAULT VALUES RETURNING id').one() : null
}

/** Saves a draft from the version it was opened at: another tab's changes are never overwritten. */
export function saveArticle(sql: SqlStorage, actor: Actor, id: number, version: number, input: ArticleInput): Article | { error: string } | null {
  const row = articleRow(sql, actor, id)
  if (!row) return null
  if (isLocked(publicationsOf(sql, id))) return { error: ARTICLE_MESSAGES.locked }
  if (row.version !== version) return { error: ARTICLE_MESSAGES.stale }
  sql.exec('UPDATE pst_articles SET version = version + 1, title = ?, doc = ?, excerpt = ?, tags = ?, alt = ?, updated_at = ? WHERE id = ?',
    input.title, JSON.stringify(input.doc), input.excerpt, JSON.stringify(input.tags), input.alt, now(), id)
  return getArticle(sql, actor, id)
}

/** A new draft with the same text and image, and nothing of where the first was sent. */
export function duplicateArticle(sql: SqlStorage, actor: Actor, id: number): { id: number } | { error: string } | null {
  const row = articleRow(sql, actor, id)
  if (!row) return null
  const bytes = row.has_image ? row.image_bytes ?? 0 : 0
  if (bytes && imageBytes(sql) + bytes > ARTICLE_LIMITS.images) return { error: ARTICLE_MESSAGES.imagesFull }
  const title = row.title && `${[...row.title].slice(0, ARTICLE_LIMITS.title - ' (salinan)'.length).join('')} (salinan)`
  const copy = sql.exec<{ id: number }>('INSERT INTO pst_articles (title, doc, excerpt, tags, alt, image_bytes, image_sha256) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
    title, row.doc, row.excerpt, row.tags, row.alt, row.has_image ? row.image_bytes : null, row.has_image ? row.image_sha256 : null).one()
  if (row.has_image) sql.exec('INSERT INTO pst_images (article_id, data) SELECT ?, data FROM pst_images WHERE article_id = ?', copy.id, id)
  return copy
}

/** Deletes the text, the image, and the results. The posts on the sites stay. */
export function removeArticle(sql: SqlStorage, actor: Actor, id: number): { ok: true } | { error: string } | null {
  const row = articleRow(sql, actor, id)
  if (!row) return null
  if (articleState(publicationsOf(sql, id)) === 'sending') return { error: ARTICLE_MESSAGES.sending }
  sql.exec('DELETE FROM pst_articles WHERE id = ?', id)
  logActivity(sql, actor, null, 'Hapus tulisan', 'berhasil', row.title || 'Tanpa judul')
  return { ok: true }
}

/** Stores the article's image at once, in place of the one it had; `null` removes it. The text and its version stay as they are. */
export function setArticleImage(sql: SqlStorage, actor: Actor, id: number, image: { data: Uint8Array; sha256: string } | null): { image: ArticleImage | null } | { error: string } | null {
  const row = articleRow(sql, actor, id)
  if (!row) return null
  if (isLocked(publicationsOf(sql, id))) return { error: ARTICLE_MESSAGES.locked }
  if (image && imageBytes(sql) - (row.image_bytes ?? 0) + image.data.byteLength > ARTICLE_LIMITS.images) return { error: ARTICLE_MESSAGES.imagesFull }
  if (image) sql.exec('INSERT INTO pst_images (article_id, data) VALUES (?, ?) ON CONFLICT (article_id) DO UPDATE SET data = excluded.data', id, image.data)
  else sql.exec('DELETE FROM pst_images WHERE article_id = ?', id)
  sql.exec('UPDATE pst_articles SET image_bytes = ?, image_sha256 = ?, updated_at = ? WHERE id = ?', image?.data.byteLength ?? null, image?.sha256 ?? null, now(), id)
  return { image: image && { bytes: image.data.byteLength, sha256: image.sha256, missing: false } }
}

export function articleImage(sql: SqlStorage, actor: Actor, id: number): ArrayBuffer | null {
  return canManage(actor) ? sql.exec<{ data: ArrayBuffer }>('SELECT data FROM pst_images WHERE article_id = ?', id).toArray()[0]?.data ?? null : null
}

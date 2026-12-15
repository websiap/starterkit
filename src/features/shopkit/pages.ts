// Halaman Tambahan (Durable Object only): the store's own text pages.
import type { FieldErrors } from './contract'
import { setBounded, storefrontCacheOf } from './cache'
import { PAGE_LIMITS, pageImages, type PageInput, type PageLink, type PageSummary, type StaticPage } from './page'
import { unusedMedia } from './products'

const SUMMARY = 'id, title, slug, visibility, updated_at AS updatedAt'

export const listPages = (sql: SqlStorage) => sql.exec<PageSummary>(`SELECT ${SUMMARY} FROM shopkit_pages ORDER BY position, id`).toArray()
export const getPage = (sql: SqlStorage, id: number) => sql.exec<StaticPage>(`SELECT ${SUMMARY}, body FROM shopkit_pages WHERE id = ?`, id).toArray()[0] ?? null

/** Adds (`id` null) or saves a page. Null for an unknown id. `unusedImages` are images nothing uses any more. */
export function savePage(sql: SqlStorage, input: PageInput, id: number | null): { page: StaticPage; unusedImages: string[] } | FieldErrors | null {
  const old = id === null ? null : getPage(sql, id)
  if (id !== null && !old) return null
  if (sql.exec('SELECT 1 FROM shopkit_pages WHERE slug = ? AND id IS NOT ?', input.slug, id).toArray().length) return { errors: { slug: 'Slug sudah dipakai halaman lain.' } }
  const now = Date.now()
  if (!old) {
    const { count, next } = sql.exec<{ count: number; next: number }>('SELECT count(*) AS count, coalesce(max(position), -1) + 1 AS next FROM shopkit_pages').one()
    if (count >= PAGE_LIMITS.pages) return { errors: { title: `Maks. ${PAGE_LIMITS.pages} halaman.` } }
    id = sql.exec<{ id: number }>('INSERT INTO shopkit_pages (title, slug, body, visibility, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
      input.title, input.slug, input.body, input.visibility, next, now, now).one().id
  } else sql.exec('UPDATE shopkit_pages SET title = ?, slug = ?, body = ?, visibility = ?, updated_at = ? WHERE id = ?', input.title, input.slug, input.body, input.visibility, now, id)
  return { page: getPage(sql, id!)!, unusedImages: unusedMedia(sql, old ? pageImages(old.body) : []) }
}

export function deletePage(sql: SqlStorage, id: number): { unusedImages: string[] } | null {
  const row = sql.exec<{ body: string }>('DELETE FROM shopkit_pages WHERE id = ? RETURNING body', id).toArray()[0]
  return row ? { unusedImages: unusedMedia(sql, pageImages(row.body)) } : null
}

/** Saves the order of pages, first to last: the order of the footer's links. */
export function orderPages(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, ids: number[]): PageSummary[] {
  storage.transactionSync(() => ids.forEach((id, position) => storage.sql.exec('UPDATE shopkit_pages SET position = ? WHERE id = ?', position, id)))
  return listPages(storage.sql)
}

export function footerPages(sql: SqlStorage): PageLink[] {
  const cache = storefrontCacheOf(sql)
  if (cache.footerPages) return cache.footerPages
  const rows = sql.exec<PageLink>(`SELECT title, slug FROM shopkit_pages WHERE visibility = 'public' ORDER BY position, id`).toArray()
  cache.footerPages = rows
  return rows
}
/** A page a visitor may open; hidden ones answer like missing ones. */
export function storePageBySlug(sql: SqlStorage, slug: string): StaticPage | null {
  const cache = storefrontCacheOf(sql)
  if (cache.pages.has(slug)) return cache.pages.get(slug)!
  const row = sql.exec<StaticPage>(`SELECT ${SUMMARY}, body FROM shopkit_pages WHERE slug = ? AND visibility <> 'hidden'`, slug).toArray()[0] ?? null
  setBounded(cache.pages, slug, row)
  return row
}

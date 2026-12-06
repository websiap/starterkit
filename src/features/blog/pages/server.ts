// Static pages, inside the Durable Object. Same rules as posts: one transaction per write, the stale-write check, the
// visibility rule, and the media uses.
import { NOW_SQL, slugify, visibleSql, type FieldErrors } from '@/features/blog/contract'
import { mediaIdsOf } from '@/features/blog/markdown'
import { dropUses, syncUses } from '@/features/blog/media/server'
import type { MenuItem, Page, PageInput, PageSummary } from './contract'

const STATE_SQL = `CASE WHEN status = 'draft' THEN 'draft' WHEN published_at > ${NOW_SQL} THEN 'scheduled' ELSE 'published' END`
const COLUMNS = `id, title, slug, body, status, ${STATE_SQL} AS state, menu_order, published_at, created_at, updated_at`
const nextStamp = (previous: string) => new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString()

export const getPage = (sql: SqlStorage, id: number): Page | null => sql.exec<Page>(`SELECT ${COLUMNS} FROM blog_pages WHERE id = ?`, id).toArray()[0] ?? null

export function listPages(sql: SqlStorage): PageSummary[] {
  return sql.exec<PageSummary>(`SELECT id, title, slug, status, ${STATE_SQL} AS state, menu_order, published_at, created_at, updated_at
    FROM blog_pages ORDER BY menu_order IS NULL, menu_order, title COLLATE NOCASE, id`).toArray()
}

export type PageResult = { page: Page } | { errors: FieldErrors } | { conflict: Page } | null

/** The first free slug from `base` that is neither taken by another page nor reserved. */
function freeSlug(sql: SqlStorage, base: string, reserved: Set<string>, except: number | null): string {
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`
    if (!reserved.has(slug) && !sql.exec('SELECT 1 FROM blog_pages WHERE slug = ? AND id IS NOT ?', slug, except).toArray().length) return slug
  }
}

/** Creates (`id` null) or updates a page. `reserved` are the first path segments routes already serve. */
export function savePage(storage: DurableObjectStorage, input: PageInput, id: number | null, expected: string | null, reserved: string[]): PageResult {
  const { sql } = storage
  return storage.transactionSync((): PageResult => {
    const current = id === null ? null : getPage(sql, id)
    if (id !== null && !current) return null
    if (current && current.updated_at !== expected) return { conflict: current }
    const taken = new Set(reserved)
    let slug = input.slug
    if (!slug) slug = freeSlug(sql, slugify(input.title).slice(0, 150) || 'halaman', taken, id)
    else if (taken.has(slug)) return { errors: { slug: `Alamat /${slug} sudah dipakai situs. Pilih alamat lain.` } }
    else if (sql.exec('SELECT 1 FROM blog_pages WHERE slug = ? AND id IS NOT ?', slug, id).toArray().length) return { errors: { slug: 'Slug sudah dipakai halaman lain.' } }
    const pageId = current
      ? (sql.exec('UPDATE blog_pages SET title = ?, slug = ?, body = ?, menu_order = ?, updated_at = ? WHERE id = ?', input.title, slug, input.body, input.menu_order, nextStamp(current.updated_at), current.id), current.id)
      : sql.exec<{ id: number }>('INSERT INTO blog_pages (title, slug, body, menu_order) VALUES (?, ?, ?, ?) RETURNING id', input.title, slug, input.body, input.menu_order).one().id
    const page = getPage(sql, pageId)!
    syncUses(sql, 'page', page.id, mediaIdsOf(page.body))
    return { page }
  })
}

export function setPageStatus(storage: DurableObjectStorage, id: number, expected: string, status: 'draft' | 'published'): PageResult {
  const { sql } = storage
  return storage.transactionSync((): PageResult => {
    const current = getPage(sql, id)
    if (!current) return null
    if (current.updated_at !== expected) return { conflict: current }
    const when = current.published_at ?? (status === 'published' ? new Date(Date.now()).toISOString() : null)
    sql.exec('UPDATE blog_pages SET status = ?, published_at = ?, updated_at = ? WHERE id = ?', status, when, nextStamp(current.updated_at), id)
    return { page: getPage(sql, id)! }
  })
}

export function deletePage(storage: DurableObjectStorage, id: number): boolean {
  return storage.transactionSync(() => {
    const deleted = storage.sql.exec('DELETE FROM blog_pages WHERE id = ? RETURNING id', id).toArray().length !== 0
    if (deleted) dropUses(storage.sql, 'page', id)
    return deleted
  })
}

export type PublicPage = Pick<Page, 'id' | 'title' | 'slug' | 'body' | 'published_at' | 'updated_at'>

export function publicPage(sql: SqlStorage, slug: string): PublicPage | null {
  return sql.exec<PublicPage>(`SELECT g.id, g.title, g.slug, g.body, g.published_at, g.updated_at FROM blog_pages g WHERE g.slug = ? AND ${visibleSql('g')}`, slug).toArray()[0] ?? null
}

export function previewPage(sql: SqlStorage, id: number): PublicPage | null {
  return sql.exec<PublicPage>('SELECT id, title, slug, body, published_at, updated_at FROM blog_pages WHERE id = ?', id).toArray()[0] ?? null
}

/** Visible pages with a menu order, for the header menu. */
export function menuPages(sql: SqlStorage): MenuItem[] {
  return sql.exec<MenuItem>(`SELECT g.title, g.slug FROM blog_pages g WHERE g.menu_order IS NOT NULL AND ${visibleSql('g')} ORDER BY g.menu_order, g.title COLLATE NOCASE`).toArray()
}

/** Every visible page, for the sitemap. */
export function visiblePages(sql: SqlStorage): Pick<Page, 'slug' | 'updated_at'>[] {
  return sql.exec<Pick<Page, 'slug' | 'updated_at'>>(`SELECT g.slug, g.updated_at FROM blog_pages g WHERE ${visibleSql('g')} ORDER BY g.slug`).toArray()
}

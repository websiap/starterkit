import type { Page, PageInput, PublishedPage } from './contract'

type Row = Omit<Page, 'path' | 'effective_published'>
const tree = `WITH RECURSIVE tree AS (
  SELECT pages.*, '/' || slug AS path, status = 'published' AS effective_published FROM pages WHERE parent_id IS NULL
  UNION ALL
  SELECT p.*, tree.path || '/' || p.slug, tree.effective_published AND p.status = 'published'
  FROM pages p JOIN tree ON p.parent_id = tree.id
)`

export function listPages(sql: SqlStorage): Page[] {
  return sql.exec<Row & { path: string; effective_published: number }>(`${tree} SELECT * FROM tree ORDER BY path`).toArray().map(page => ({ ...page, effective_published: !!page.effective_published }))
}
export function findPublishedPage(sql: SqlStorage, path: string): PublishedPage | null {
  const page = sql.exec<Row & { path: string; effective_published: number }>(`${tree} SELECT * FROM tree WHERE path = ? AND effective_published = 1`, path).toArray()[0]
  if (!page) return null
  const ancestors = sql.exec<Pick<Page, 'title' | 'path'>>(`${tree}, ancestors AS (
    SELECT id, parent_id, title, path FROM tree WHERE id = ?
    UNION ALL SELECT t.id, t.parent_id, t.title, t.path FROM tree t JOIN ancestors a ON t.id = a.parent_id
  ) SELECT title, path FROM ancestors ORDER BY length(path)`, page.parent_id).toArray()
  return { ...page, effective_published: true, ancestors }
}
// Root slugs that would shadow app routes (SPAs, account screens, public features, Vite paths).
const RESERVED_ROOT_SLUGS = ['admin', 'api', 'app', 'assets', 'login', 'notes', 'password', 'posts', 'setup', 'signup', 'src']

export function savePage(sql: SqlStorage, input: PageInput, id?: number): { page: Page } | { error: 'not_found' | 'slug_conflict' | 'parent_missing' | 'cycle' | 'reserved' } {
  if (id !== undefined && !sql.exec('SELECT id FROM pages WHERE id = ?', id).toArray()[0]) return { error: 'not_found' }
  if (input.parent_id === null && RESERVED_ROOT_SLUGS.includes(input.slug)) return { error: 'reserved' }
  if (input.parent_id !== null) {
    if (!sql.exec('SELECT id FROM pages WHERE id = ?', input.parent_id).toArray()[0]) return { error: 'parent_missing' }
    if (id !== undefined && sql.exec(`WITH RECURSIVE descendants(id) AS (SELECT ? UNION ALL SELECT pages.id FROM pages JOIN descendants ON pages.parent_id = descendants.id) SELECT id FROM descendants WHERE id = ?`, id, input.parent_id).toArray()[0]) return { error: 'cycle' }
  }
  try {
    const page = id === undefined
      ? sql.exec<{ id: number }>('INSERT INTO pages (title,slug,content,status,parent_id) VALUES (?,?,?,?,?) RETURNING id', input.title,input.slug,input.content,input.status,input.parent_id).one()
      : sql.exec<{ id: number }>("UPDATE pages SET title=?,slug=?,content=?,status=?,parent_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? RETURNING id",input.title,input.slug,input.content,input.status,input.parent_id,id).one()
    return { page: listPages(sql).find(row => row.id === page.id)! }
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) return { error: 'slug_conflict' }
    throw error
  }
}
export function deletePage(sql: SqlStorage, id: number): { success: true } | { error: 'not_found' | 'has_children' } {
  if (sql.exec('SELECT id FROM pages WHERE parent_id = ? LIMIT 1', id).toArray()[0]) return { error: 'has_children' }
  return sql.exec('DELETE FROM pages WHERE id = ? RETURNING id', id).toArray().length ? { success: true } : { error: 'not_found' }
}

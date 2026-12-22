// Lists of bookmarks, nested through `parent_id`. Runs inside the Durable Object. A smart list has a query and
// holds what it finds; any other holds what was put in. Sharing comes in phase 3 (docs/keepit/PLAN.md).
import type { BookmarkList, ListUpdate, NewList } from './contract'
import { ownsBookmark } from './bookmarks'
import { FILTERED, smartSql } from './filters'
import { notFound, type Failure } from './failure'
import { newId } from './ids'

type Row = { id: string; name: string; description: string | null; icon: string; parent_id: string | null; query: string | null }
const COLUMNS = 'l.id, l.name, l.description, l.icon, l.parent_id, l.query'
const present = ({ parent_id, ...row }: Row): BookmarkList =>
  ({ ...row, parentId: parent_id, type: row.query === null ? 'manual' : 'smart', public: false, hasCollaborators: false, userRole: 'owner' })

export const findList = (sql: SqlStorage, userId: number, id: string) =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_lists l WHERE l.id = ? AND l.user_id = ?`, id, userId).toArray()[0] ?? null

export const listLists = (sql: SqlStorage, userId: number): BookmarkList[] =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_lists l WHERE l.user_id = ? ORDER BY l.created_at, l.id`, userId).toArray().map(present)

export function getList(sql: SqlStorage, userId: number, id: string): BookmarkList | Failure {
  const row = findList(sql, userId, id)
  return row ? present(row) : notFound('List')
}

/** Refuses a parent that is not the user's, or that is `id` itself or below it (a loop has no top to show). */
function parentError(sql: SqlStorage, userId: number, parentId: string, id?: string): Failure | null {
  if (!findList(sql, userId, parentId)) return { error: 'BAD_REQUEST', message: 'Parent list not found.' }
  for (let above: string | null = parentId; above !== null; above = findList(sql, userId, above)?.parent_id ?? null) {
    if (above === id) return { error: 'BAD_REQUEST', message: "A list can't be placed inside itself or a list below it." }
  }
  return null
}

export function createList(sql: SqlStorage, userId: number, { name, description, icon, parentId, query }: NewList): BookmarkList | Failure {
  const error = parentId === null ? null : parentError(sql, userId, parentId)
  if (error) return error
  const id = newId()
  sql.exec('INSERT INTO kp_lists (id, user_id, parent_id, name, description, icon, query) VALUES (?, ?, ?, ?, ?, ?, ?)', id, userId, parentId, name, description, icon, query)
  return getList(sql, userId, id)
}

export function editList(sql: SqlStorage, userId: number, { listId, ...changes }: ListUpdate): BookmarkList | Failure {
  const row = findList(sql, userId, listId)
  if (!row) return notFound('List')
  if (changes.query !== undefined && row.query === null) return { error: 'BAD_REQUEST', message: 'Manual lists cannot have a query.' }
  const next = { name: row.name, description: row.description, icon: row.icon, parentId: row.parent_id, query: row.query, ...changes }
  const error = next.parentId === null || next.parentId === row.parent_id ? null : parentError(sql, userId, next.parentId, listId)
  if (error) return error
  sql.exec('UPDATE kp_lists SET name = ?, description = ?, icon = ?, parent_id = ?, query = ? WHERE id = ?', next.name, next.description, next.icon, next.parentId, next.query, listId)
  return getList(sql, userId, listId)
}

/** Deletes a list, never its bookmarks. Lists inside it move to the top, or go too with `deleteChildren`. */
export function deleteList(sql: SqlStorage, userId: number, id: string, deleteChildren: boolean): null | Failure {
  if (!findList(sql, userId, id)) return notFound('List')
  if (deleteChildren) {
    sql.exec(`WITH RECURSIVE below(id) AS (SELECT ? UNION SELECT l.id FROM kp_lists l JOIN below ON l.parent_id = below.id)
      DELETE FROM kp_lists WHERE id IN (SELECT id FROM below)`, id)
  } else sql.exec('DELETE FROM kp_lists WHERE id = ?', id)
  return null
}

/** A list whose bookmarks are chosen by hand. */
function manualError(sql: SqlStorage, userId: number, listId: string): Failure | null {
  const list = findList(sql, userId, listId)
  if (!list) return notFound('List')
  return list.query === null ? null : { error: 'BAD_REQUEST', message: "A smart list fills itself: change its query instead." }
}

export function addToList(sql: SqlStorage, userId: number, listId: string, bookmarkId: string): null | Failure {
  const error = manualError(sql, userId, listId)
  if (error) return error
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  sql.exec('INSERT INTO kp_list_items (list_id, bookmark_id) VALUES (?, ?) ON CONFLICT DO NOTHING', listId, bookmarkId)
  return null
}

export function removeFromList(sql: SqlStorage, userId: number, listId: string, bookmarkId: string): null | Failure {
  const error = manualError(sql, userId, listId)
  if (error) return error
  const removed = sql.exec('DELETE FROM kp_list_items WHERE list_id = ? AND bookmark_id = ? RETURNING list_id', listId, bookmarkId).toArray().length
  return removed ? null : { error: 'BAD_REQUEST', message: 'The bookmark is not in this list.' }
}

export function listsOfBookmark(sql: SqlStorage, userId: number, bookmarkId: string): BookmarkList[] | Failure {
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  return sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_list_items i JOIN kp_lists l ON l.id = i.list_id
    WHERE i.bookmark_id = ? AND l.user_id = ? ORDER BY l.created_at, l.id`, bookmarkId, userId).toArray().map(present)
}

// Counting a smart list goes through all the user's bookmarks, and the app asks each time it shows the lists. So the
// sizes are kept in memory until a write (`forgetSizes`, called by the plugin's afterWrite), and for ten minutes at
// most: `age:<7d` moves on by itself.
const cache = new WeakMap<SqlStorage, Map<number, { at: number; sizes: Map<string, number> }>>()
export const forgetSizes = (sql: SqlStorage) => { cache.delete(sql) }

/** How many bookmarks each list holds, empty lists included. */
export function listSizes(sql: SqlStorage, userId: number): Map<string, number> {
  const users = cache.get(sql) ?? new Map<number, { at: number; sizes: Map<string, number> }>()
  cache.set(sql, users)
  const kept = users.get(userId)
  if (kept && Date.now() - kept.at < 10 * 60 * 1000) return kept.sizes
  const sizes = new Map(sql.exec<{ id: string; query: string | null; size: number }>(`SELECT l.id, l.query, count(i.list_id) AS size FROM kp_lists l
    LEFT JOIN kp_list_items i ON i.list_id = l.id WHERE l.user_id = ? GROUP BY l.id`, userId).toArray().map(({ id, query, size }) => {
    if (query === null) return [id, size]
    const params: (string | number)[] = [userId]
    const where = smartSql(sql, userId, { id, query }, params)
    return [id, sql.exec<{ n: number }>(`SELECT count(*) AS n FROM kp_bookmarks b ${FILTERED} WHERE b.user_id = ? AND ${where}`, ...params).one().n]
  }))
  users.set(userId, { at: Date.now(), sizes })
  return sizes
}

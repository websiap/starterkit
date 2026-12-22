// Lists of bookmarks, nested through `parent_id`. Runs inside the Durable Object. Manual lists only: smart lists come in
// phase 2, sharing in phase 3 (docs/keepit/PLAN.md).
import type { BookmarkList, ListUpdate, NewList } from './contract'
import { ownsBookmark } from './bookmarks'
import { notFound, type Failure } from './failure'
import { newId } from './ids'

type Row = { id: string; name: string; description: string | null; icon: string; parent_id: string | null }
const COLUMNS = 'l.id, l.name, l.description, l.icon, l.parent_id'
const present = ({ parent_id, ...row }: Row): BookmarkList =>
  ({ ...row, parentId: parent_id, type: 'manual', query: null, public: false, hasCollaborators: false, userRole: 'owner' })

const find = (sql: SqlStorage, userId: number, id: string) =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_lists l WHERE l.id = ? AND l.user_id = ?`, id, userId).toArray()[0] ?? null

export const ownsList = (sql: SqlStorage, userId: number, id: string) => find(sql, userId, id) !== null

export const listLists = (sql: SqlStorage, userId: number): BookmarkList[] =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_lists l WHERE l.user_id = ? ORDER BY l.created_at, l.id`, userId).toArray().map(present)

export function getList(sql: SqlStorage, userId: number, id: string): BookmarkList | Failure {
  const row = find(sql, userId, id)
  return row ? present(row) : notFound('List')
}

/** Refuses a parent that is not the user's, or that is `id` itself or below it (a loop has no top to show). */
function parentError(sql: SqlStorage, userId: number, parentId: string, id?: string): Failure | null {
  if (!ownsList(sql, userId, parentId)) return { error: 'BAD_REQUEST', message: 'Parent list not found.' }
  for (let above: string | null = parentId; above !== null; above = find(sql, userId, above)?.parent_id ?? null) {
    if (above === id) return { error: 'BAD_REQUEST', message: "A list can't be placed inside itself or a list below it." }
  }
  return null
}

export function createList(sql: SqlStorage, userId: number, { name, description, icon, parentId }: NewList): BookmarkList | Failure {
  const error = parentId === null ? null : parentError(sql, userId, parentId)
  if (error) return error
  const id = newId()
  sql.exec('INSERT INTO kp_lists (id, user_id, parent_id, name, description, icon) VALUES (?, ?, ?, ?, ?, ?)', id, userId, parentId, name, description, icon)
  return getList(sql, userId, id)
}

export function editList(sql: SqlStorage, userId: number, { listId, ...changes }: ListUpdate): BookmarkList | Failure {
  const row = find(sql, userId, listId)
  if (!row) return notFound('List')
  const next = { name: row.name, description: row.description, icon: row.icon, parentId: row.parent_id, ...changes }
  const error = next.parentId === null || next.parentId === row.parent_id ? null : parentError(sql, userId, next.parentId, listId)
  if (error) return error
  sql.exec('UPDATE kp_lists SET name = ?, description = ?, icon = ?, parent_id = ? WHERE id = ?', next.name, next.description, next.icon, next.parentId, listId)
  return getList(sql, userId, listId)
}

/** Deletes a list, never its bookmarks. Lists inside it move to the top, or go too with `deleteChildren`. */
export function deleteList(sql: SqlStorage, userId: number, id: string, deleteChildren: boolean): null | Failure {
  if (!ownsList(sql, userId, id)) return notFound('List')
  if (deleteChildren) {
    sql.exec(`WITH RECURSIVE below(id) AS (SELECT ? UNION SELECT l.id FROM kp_lists l JOIN below ON l.parent_id = below.id)
      DELETE FROM kp_lists WHERE id IN (SELECT id FROM below)`, id)
  } else sql.exec('DELETE FROM kp_lists WHERE id = ?', id)
  return null
}

export function addToList(sql: SqlStorage, userId: number, listId: string, bookmarkId: string): null | Failure {
  if (!ownsList(sql, userId, listId)) return notFound('List')
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  sql.exec('INSERT INTO kp_list_items (list_id, bookmark_id) VALUES (?, ?) ON CONFLICT DO NOTHING', listId, bookmarkId)
  return null
}

export function removeFromList(sql: SqlStorage, userId: number, listId: string, bookmarkId: string): null | Failure {
  if (!ownsList(sql, userId, listId)) return notFound('List')
  const removed = sql.exec('DELETE FROM kp_list_items WHERE list_id = ? AND bookmark_id = ? RETURNING list_id', listId, bookmarkId).toArray().length
  return removed ? null : { error: 'BAD_REQUEST', message: 'The bookmark is not in this list.' }
}

export function listsOfBookmark(sql: SqlStorage, userId: number, bookmarkId: string): BookmarkList[] | Failure {
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  return sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_list_items i JOIN kp_lists l ON l.id = i.list_id
    WHERE i.bookmark_id = ? AND l.user_id = ? ORDER BY l.created_at, l.id`, bookmarkId, userId).toArray().map(present)
}

/** How many bookmarks each list holds, empty lists included. */
export const listSizes = (sql: SqlStorage, userId: number): Map<string, number> =>
  new Map(sql.exec<{ id: string; size: number }>(`SELECT l.id, count(i.list_id) AS size FROM kp_lists l LEFT JOIN kp_list_items i ON i.list_id = l.id
    WHERE l.user_id = ? GROUP BY l.id`, userId).toArray().map(({ id, size }) => [id, size]))

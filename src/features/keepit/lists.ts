// Lists of bookmarks, nested through `parent_id`. Runs inside the Durable Object. A smart list has a query and
// holds what it finds; any other holds what was put in, and may be shared (sharing.ts).
import type { BookmarkList, ListRole, ListUpdate, NewList } from './contract'
import { ownerError } from './access'
import { FILTERED, smartSql } from './filters'
import { notFound, type Failure } from './failure'
import { newId } from './ids'

type Row = {
  id: string; user_id: number; name: string; description: string | null; icon: string; parent_id: string | null; query: string | null
  shared: number; role: 'owner' | ListRole | null
}
/** Lists with the role of user ?1 in them: null for a stranger, so every query must leave those out. */
const LISTS = `SELECT l.id, l.user_id, l.name, l.description, l.icon, l.parent_id, l.query, EXISTS (SELECT 1 FROM kp_list_members WHERE list_id = l.id) AS shared,
  CASE WHEN l.user_id = ?1 THEN 'owner' ELSE m.role END AS role FROM kp_lists l LEFT JOIN kp_list_members m ON m.list_id = l.id AND m.user_id = ?1`
/** The ids of the lists user ?1 owns or is a member of. */
const VISIBLE = 'SELECT id FROM kp_lists WHERE user_id = ?1 UNION ALL SELECT list_id FROM kp_list_members WHERE user_id = ?1'
/** Where the owner keeps a shared list says nothing to a member. */
const present = ({ id, name, description, icon, query, parent_id, shared, role }: Row): BookmarkList => ({
  id, name, description, icon, query, parentId: role === 'owner' ? parent_id : null, type: query === null ? 'manual' : 'smart',
  public: false, hasCollaborators: shared === 1, userRole: role!,
})

/** A list the user may see: their own, or one shared with them (`role`). */
export function findList(sql: SqlStorage, userId: number, id: string): Row | null {
  const row = sql.exec<Row>(`${LISTS} WHERE l.id = ?2`, userId, id).toArray()[0]
  return row?.role ? row : null
}
const ownList = (sql: SqlStorage, userId: number, id: string) => {
  const row = findList(sql, userId, id)
  return row?.role === 'owner' ? row : null
}

/** Refuses anybody but the list's owner. */
export const manageError = (list: Row | null): Failure | null =>
  !list ? notFound('List') : list.role === 'owner' ? null : { error: 'FORBIDDEN', message: 'Only the owner of this list can do this.' }

/** The user's own lists, then those shared with them. */
export const listLists = (sql: SqlStorage, userId: number): BookmarkList[] =>
  sql.exec<Row>(`${LISTS} WHERE l.id IN (${VISIBLE}) ORDER BY l.user_id <> ?1, l.created_at, l.id`, userId).toArray().map(present)

export function getList(sql: SqlStorage, userId: number, id: string): BookmarkList | Failure {
  const row = findList(sql, userId, id)
  return row ? present(row) : notFound('List')
}

/** Refuses a parent that is not the user's, or that is `id` itself or below it (a loop has no top to show). */
function parentError(sql: SqlStorage, userId: number, parentId: string, id?: string): Failure | null {
  if (!ownList(sql, userId, parentId)) return { error: 'BAD_REQUEST', message: 'Parent list not found.' }
  for (let above: string | null = parentId; above !== null; above = ownList(sql, userId, above)?.parent_id ?? null) {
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
  const refused = manageError(row)
  if (!row || refused) return refused ?? notFound('List')
  if (changes.query !== undefined && row.query === null) return { error: 'BAD_REQUEST', message: 'Manual lists cannot have a query.' }
  const next = { name: row.name, description: row.description, icon: row.icon, parentId: row.parent_id, query: row.query, ...changes }
  const error = next.parentId === null || next.parentId === row.parent_id ? null : parentError(sql, userId, next.parentId, listId)
  if (error) return error
  sql.exec('UPDATE kp_lists SET name = ?, description = ?, icon = ?, parent_id = ?, query = ? WHERE id = ?', next.name, next.description, next.icon, next.parentId, next.query, listId)
  return getList(sql, userId, listId)
}

/** Deletes a list, never its bookmarks. Lists inside it move to the top, or go too with `deleteChildren`. */
export function deleteList(sql: SqlStorage, userId: number, id: string, deleteChildren: boolean): null | Failure {
  const error = manageError(findList(sql, userId, id))
  if (error) return error
  if (deleteChildren) {
    sql.exec(`WITH RECURSIVE below(id) AS (SELECT ? UNION SELECT l.id FROM kp_lists l JOIN below ON l.parent_id = below.id)
      DELETE FROM kp_lists WHERE id IN (SELECT id FROM below)`, id)
  } else sql.exec('DELETE FROM kp_lists WHERE id = ?', id)
  return null
}

/** Refuses a list the user may not put bookmarks in or take them out of. */
function contentError(sql: SqlStorage, userId: number, listId: string): Failure | null {
  const list = findList(sql, userId, listId)
  if (!list) return notFound('List')
  if (list.role === 'viewer') return { error: 'FORBIDDEN', message: 'You can only view this list.' }
  return list.query === null ? null : { error: 'BAD_REQUEST', message: "A smart list fills itself: change its query instead." }
}

/** Only a bookmark of one's own: the trigger on `kp_list_members` counts on it. */
export function addToList(sql: SqlStorage, userId: number, listId: string, bookmarkId: string): null | Failure {
  const error = contentError(sql, userId, listId) ?? ownerError(sql, userId, bookmarkId)
  if (error) return error
  sql.exec('INSERT INTO kp_list_items (list_id, bookmark_id) VALUES (?, ?) ON CONFLICT DO NOTHING', listId, bookmarkId)
  return null
}

/** Anybody's bookmark, not only one's own. */
export function removeFromList(sql: SqlStorage, userId: number, listId: string, bookmarkId: string): null | Failure {
  const error = contentError(sql, userId, listId)
  if (error) return error
  const removed = sql.exec('DELETE FROM kp_list_items WHERE list_id = ? AND bookmark_id = ? RETURNING list_id', listId, bookmarkId).toArray().length
  return removed ? null : { error: 'BAD_REQUEST', message: 'The bookmark is not in this list.' }
}

export function listsOfBookmark(sql: SqlStorage, userId: number, bookmarkId: string): BookmarkList[] | Failure {
  const error = ownerError(sql, userId, bookmarkId)
  if (error) return error
  return sql.exec<Row>(`${LISTS} WHERE l.id IN (SELECT list_id FROM kp_list_items WHERE bookmark_id = ?2) AND (l.user_id = ?1 OR m.user_id IS NOT NULL)
    ORDER BY l.user_id <> ?1, l.created_at, l.id`, userId, bookmarkId).toArray().map(present)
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
    LEFT JOIN kp_list_items i ON i.list_id = l.id WHERE l.id IN (${VISIBLE}) GROUP BY l.id`, userId).toArray().map(({ id, query, size }) => {
    if (query === null) return [id, size]
    // Always the user's own: a smart list cannot be shared.
    const params: (string | number)[] = [userId]
    const where = smartSql(sql, userId, { id, query }, params)
    return [id, sql.exec<{ n: number }>(`SELECT count(*) AS n FROM kp_bookmarks b ${FILTERED} WHERE b.user_id = ? AND ${where}`, ...params).one().n]
  }))
  users.set(userId, { at: Date.now(), sizes })
  return sizes
}

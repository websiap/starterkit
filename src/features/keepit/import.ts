// Bookmarks and lists from a file of another program (docs/keepit/SPEC.md, "Import"). Importing the same file again
// changes nothing. Runs inside the Durable Object.
import type { ImportedBookmark, ImportedList, ImportedLists, ImportProblem, ImportResult } from './contract'
import { findLink, insertBookmark } from './bookmarks'
import { startImported } from './jobs'
import { createList } from './lists'
import { indexBookmark } from './search-index'
import { updateBookmarkTags } from './tags'

/** Makes the file's lists, or finds those the user has under the same name in the same place. */
export function importLists(sql: SqlStorage, userId: number, lists: ImportedList[]): ImportedLists {
  const byRef = new Map(lists.map(list => [list.ref, list]))
  const ids: Record<string, string> = {}
  const skipped: string[] = []
  // Parents first. One that is missing, was skipped, or lies in a circle leaves its lists at the top.
  const seen = new Set<string>()
  const place = (item: ImportedList) => {
    if (seen.has(item.ref)) return
    // Up to the first one already placed, then down again: a file may nest deeper than calls can.
    const path: ImportedList[] = []
    for (let above: ImportedList | undefined = item; above && !seen.has(above.ref); above = above.parentRef === null ? undefined : byRef.get(above.parentRef)) {
      seen.add(above.ref)
      path.push(above)
    }
    for (const { ref, parentRef, name, list } of path.reverse()) {
      if (!list) { skipped.push(name); continue }
      const parentId = parentRef === null ? null : ids[parentRef] ?? null
      const known = sql.exec<{ id: string }>('SELECT id FROM kp_lists WHERE user_id = ? AND name = ? AND parent_id IS ? AND query IS ? LIMIT 1', userId, list.name, parentId, list.query).toArray()[0]
      const made = known ?? createList(sql, userId, { ...list, parentId })
      if ('error' in made) skipped.push(name)
      else ids[ref] = made.id
    }
  }
  lists.forEach(place)
  return { ids, skipped }
}

const findText = (sql: SqlStorage, userId: number, text: string, createdAt: Date) =>
  sql.exec<{ id: string }>("SELECT b.id FROM kp_bookmarks b JOIN kp_texts x ON x.bookmark_id = b.id WHERE b.user_id = ? AND b.created_at = ? AND b.type = 'text' AND x.text = ? LIMIT 1",
    userId, createdAt.toISOString(), text).toArray()[0]?.id

/** Adds what is new. A bookmark the user has keeps everything, and gets the file's tags and lists too. */
export function importBookmarks(sql: SqlStorage, userId: number, items: (ImportedBookmark | ImportProblem)[]): ImportResult {
  const lists = new Set(sql.exec<{ id: string }>('SELECT id FROM kp_lists WHERE user_id = ? AND query IS NULL', userId).toArray().map(list => list.id))
  const result: ImportResult = { added: 0, existing: 0, refused: [] }
  let links = false
  items.forEach((item, index) => {
    if (typeof item === 'string') { result.refused.push({ index, problem: item }); return }
    const { bookmark, tags, listIds } = item
    const known = bookmark.type === 'link' ? findLink(sql, userId, bookmark.url) : bookmark.createdAt && findText(sql, userId, bookmark.text, bookmark.createdAt)
    // Its page is read when its turn comes (jobs.ts, `import`).
    const id = known ?? insertBookmark(sql, userId, bookmark, 'success')
    if (known) result.existing++
    else {
      result.added++
      links ||= bookmark.type === 'link'
      if (!tags.length) indexBookmark(sql, id)
    }
    // Indexes the bookmark when it gives it a tag.
    if (tags.length) updateBookmarkTags(sql, userId, { bookmarkId: id, attach: tags.map(tagName => ({ tagName, attachedBy: 'human' })), detach: [] })
    for (const listId of listIds) if (lists.has(listId)) sql.exec('INSERT INTO kp_list_items (list_id, bookmark_id) VALUES (?, ?) ON CONFLICT DO NOTHING', listId, id)
  })
  if (links) startImported(sql)
  return result
}

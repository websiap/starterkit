// Changed addresses (SPEC §7.3): the old one redirects (301) to where the entry is now, until another entry uses it.
// A row names the entry, not a destination: the destination is always its live address, so redirects never chain. It is
// read only for a path nothing else answers, so a live page always wins and other pages cost nothing.
import { listAddressOf } from '@/features/cms/site/server'
import { PublicData, publishedRow } from '@/features/cms/templates/server'

/** The live address of an entry and of the published pages below it. */
function addresses(sql: SqlStorage, id: number): Map<number, string> {
  const found = new Map<number, string>()
  const data = new PublicData(sql, 'published')
  const tree = sql.exec<{ id: number }>(
    `WITH RECURSIVE tree(id) AS (
       SELECT ?1 UNION SELECT e.id FROM cms_entries e JOIN tree t ON e.published_parent_id = t.id WHERE e.published_revision IS NOT NULL
     ) SELECT id FROM tree`, id,
  ).toArray()
  for (const { id } of tree) {
    const row = publishedRow(sql, id)
    const url = row && data.url(row)
    if (url) found.set(id, url)
  }
  return found
}

/** Runs a write that may change the address of entry `id`, or take it off the site, and remembers what it was. */
export function keepOldAddresses(sql: SqlStorage, id: number, write: () => void) {
  const before = addresses(sql, id)
  write()
  const after = addresses(sql, id)
  // An address a live entry uses redirects nowhere.
  for (const path of after.values()) sql.exec('DELETE FROM cms_redirects WHERE path = ?', path)
  const now = new Date().toISOString()
  for (const [entry, path] of before) {
    if (after.get(entry) !== path) sql.exec('INSERT OR REPLACE INTO cms_redirects (path, entry_id, created_at) VALUES (?, ?, ?)', path, entry, now)
  }
}

/**
 * Runs a write that moves every page of a type, from the list address `from` to `to`, and remembers the old addresses:
 * of each published entry, and of the list.
 */
export function keepOldTypeAddresses(sql: SqlStorage, type: string, list: { from: string; to: string }, write: () => void) {
  const ids = sql.exec<{ id: number }>('SELECT id FROM cms_entries WHERE type_id = ? AND published_revision IS NOT NULL', type).toArray().map(row => row.id)
  const urls = () => {
    // One instance per reading: it keeps the routes it has read.
    const data = new PublicData(sql, 'published')
    return new Map(ids.flatMap(id => {
      const url = data.url(publishedRow(sql, id)!)
      return url ? [[id, url] as const] : []
    }))
  }
  const before = urls()
  write()
  const after = urls()
  for (const path of after.values()) sql.exec('DELETE FROM cms_redirects WHERE path = ?', path)
  const now = new Date().toISOString()
  for (const [entry, path] of before) {
    if (after.get(entry) !== path) sql.exec('INSERT OR REPLACE INTO cms_redirects (path, entry_id, created_at) VALUES (?, ?, ?)', path, entry, now)
  }
  sql.exec('DELETE FROM cms_page_redirects WHERE path = ?', list.to)
  if (list.from !== list.to) sql.exec('INSERT OR REPLACE INTO cms_page_redirects (path, type_id, created_at) VALUES (?, ?, ?)', list.from, type, now)
}

/** Where a path that nothing answers has moved to, or null. */
export function redirectFor(sql: SqlStorage, path: string): string | null {
  const moved = (from: string) => sql.exec<{ entry_id: number }>('SELECT entry_id FROM cms_redirects WHERE path = ?', from).toArray()[0]?.entry_id
  const id = moved(path)
  const row = id === undefined ? undefined : publishedRow(sql, id)
  const url = row && new PublicData(sql, 'published').url(row)
  // Never to itself, and never to an address that has moved on in turn.
  if (url) return url !== path && moved(url) === undefined ? url : null
  // The old address of a type's list.
  const type = sql.exec<{ type_id: string }>('SELECT type_id FROM cms_page_redirects WHERE path = ?', path).toArray()[0]?.type_id
  const list = type === undefined ? null : listAddressOf(sql, type)
  return list !== path ? list : null
}

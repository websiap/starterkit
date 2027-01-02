// Changed addresses (SPEC §7.3): the old one redirects (301) to where the entry is now, until another entry uses it.
// A row names the entry (or, for a type whose address changed, the type), not a destination: the destination is always
// a live address, so redirects never chain. They are read only for a path nothing else answers, so a live page always
// wins and other pages cost nothing.
import { listAddressOf } from '@/features/cms/site/server'
import { PublicData, publishedRow, publishedUnder } from '@/features/cms/templates/server'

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
 * Runs a write that moves every page of a type, from the list address `from` to `to`. One row stands for all of them
 * (`redirectFor` looks for a path under an old address among the type's pages of now), so a move writes as much for
 * ten thousand entries as for ten.
 */
export function keepOldTypeAddresses(sql: SqlStorage, type: string, list: { from: string; to: string }, write: () => void) {
  write()
  sql.exec('DELETE FROM cms_page_redirects WHERE path = ?', list.to)
  if (list.from !== list.to) sql.exec('INSERT OR REPLACE INTO cms_page_redirects (path, type_id, created_at) VALUES (?, ?, ?)', list.from, type, new Date().toISOString())
  // Moving back: a page that answers again must not count as an address that moved on. Only renames wrote these rows.
  const under = sql.exec<{ path: string }>('SELECT path FROM cms_redirects WHERE path >= ? AND path < ?', `${list.to}/`, `${list.to}0`).toArray()
  for (const { path } of under) {
    if (publishedUnder(sql, type, path.slice(list.to.length + 1))) sql.exec('DELETE FROM cms_redirects WHERE path = ?', path)
  }
}

const moved = (sql: SqlStorage, path: string) =>
  sql.exec<{ entry_id: number }>('SELECT entry_id FROM cms_redirects WHERE path = ?', path).toArray()[0]?.entry_id

const liveUrl = (sql: SqlStorage, id: number | undefined) => {
  const row = id === undefined ? undefined : publishedRow(sql, id)
  return row ? new PublicData(sql, 'published').url(row) : null
}

const typeAt = (sql: SqlStorage, path: string) =>
  sql.exec<{ type_id: string }>('SELECT type_id FROM cms_page_redirects WHERE path = ?', path).toArray()[0]?.type_id

/** Where a path that nothing answers has moved to, or null. */
export function redirectFor(sql: SqlStorage, path: string): string | null {
  const url = liveUrl(sql, moved(sql, path))
  // Never to itself, and never to an address that has moved on in turn.
  if (url) return url !== path && moved(sql, url) === undefined ? url : null
  // The old address of a type's list.
  const type = typeAt(sql, path)
  if (type !== undefined) {
    const list = listAddressOf(sql, type)
    return list !== path ? list : null
  }
  return underOldAddress(sql, path)
}

const DETAIL = "SELECT t.type_id, b.pattern FROM cms_bindings b JOIN cms_templates t ON t.id = b.template_id WHERE t.view = 'detail'"

/**
 * A page under an address its type had before, or under today's after the type came back: the entry with those slugs
 * now, or else the one a rename took them from, whichever address the type had then.
 */
function underOldAddress(sql: SqlStorage, path: string): string | null {
  const cut = path.indexOf('/', 1)
  // Nothing to look for on a site whose types never moved.
  if (cut < 0 || !sql.exec('SELECT 1 FROM cms_page_redirects LIMIT 1').toArray().length) return null
  const prefix = path.slice(0, cut)
  // By the pattern's index, so a path that belongs to no type costs next to nothing.
  const type = typeAt(sql, prefix) ?? sql.exec<{ type_id: string }>(`${DETAIL} AND b.pattern IN (?, ?)`, `${prefix}/:slug`, `${prefix}/*path`).toArray()[0]?.type_id
  if (type === undefined) return null
  const current = sql.exec<{ pattern: string }>(`${DETAIL} AND t.type_id = ?`, type).toArray()[0]?.pattern.replace(/\/(:slug|\*path)$/, '')
  if (current === undefined) return null
  const rest = path.slice(cut)
  const live = publishedUnder(sql, type, rest.slice(1))
  let url = live ? new PublicData(sql, 'published').url(live) : null
  if (!url) {
    const before = sql.exec<{ path: string }>('SELECT path FROM cms_page_redirects WHERE type_id = ?', type).toArray()
    const renamed = sql.exec<{ entry_id: number }>(
      'SELECT entry_id FROM cms_redirects WHERE path IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC LIMIT 1',
      JSON.stringify([current, ...before.map(row => row.path)].map(address => address + rest)),
    ).toArray()[0]
    url = liveUrl(sql, renamed?.entry_id)
  }
  return url !== path ? url : null
}

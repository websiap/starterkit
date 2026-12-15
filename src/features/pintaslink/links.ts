// Links and their tags. Runs inside the Db Durable Object. A deleted link keeps its row (a tombstone with its code), so
// a code that may be printed somewhere is never given out again.
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { CODE_ALPHABET, CODE_LENGTH, dayStart, addDays, hostOf, isDay, QR_DEFAULT, RESERVED_CODES, type Link, type LinkInput, type LinkPatch, type Zone } from './contract'

export type LinkResult = { link: Link } | { error: string; status: 400 | 404 | 409 }
export type Resolved = { id: number; destination: string } | 'gone' | null

const MAX_RESOLVE_CACHE = 1000
const resolveCache = new WeakMap<SqlStorage, Map<string, Resolved>>()

function resolveMapOf(sql: SqlStorage): Map<string, Resolved> {
  let map = resolveCache.get(sql)
  if (!map) {
    map = new Map()
    resolveCache.set(sql, map)
  }
  return map
}

function invalidateResolveCache(sql: SqlStorage): void {
  resolveCache.delete(sql)
}

type Row = Omit<Link, 'tags' | 'qr'> & { tags: string; qr_style: string }

// `char(31)` (unit separator) never appears in a tag typed in a form field.
const SOURCE = `(SELECT l.*, l.code || ' ' || l.title || ' ' || l.destination AS haystack,
  coalesce((SELECT group_concat(tag, char(31)) FROM pintaslink_tags WHERE link_id = l.id), '') AS tags,
  coalesce(d.clicks, 0) AS clicks, coalesce(d.scans, 0) AS scans, coalesce(d.clicks + d.scans, 0) AS visits
  FROM pintaslink_links l LEFT JOIN (SELECT link_id, sum(clicks) AS clicks, sum(scans) AS scans FROM pintaslink_daily GROUP BY link_id) d ON d.link_id = l.id
  WHERE l.deleted_at IS NULL)`
const COLUMNS = 'id, code, destination, title, state, tags, qr_style, clicks, scans, created_at, updated_at'

const LIST: ListSpec = {
  search: 'haystack',
  sort: { title: 'title COLLATE NOCASE', code: 'code', created_at: 'created_at', visits: 'visits' },
  defaultSort: '-created_at',
  facets: { state: { column: 'state', values: { active: 'active', archived: 'archived', off: 'off' } } },
}

const toLink = ({ qr_style, tags, ...row }: Row): Link =>
  ({ ...row, tags: tags ? tags.split('\x1f') : [], qr: { ...QR_DEFAULT, ...JSON.parse(qr_style) as Partial<Link['qr']> } })
const missing = { error: 'Link tidak ditemukan.', status: 404 } as const

/** `search`: the request's query string (q, sort, page, size, state, tag, from, to). Archived links show only when asked for. */
export function listLinks(sql: SqlStorage, search: string): ListPage<Link> {
  const params = new URLSearchParams(search)
  const state = parseListQuery(params, LIST)
  const where = ['1 = 1']
  const values: SqlStorageValue[] = []
  if (!state.filters.state?.length) where.push(`state <> 'archived'`)
  const tag = params.get('tag')
  if (tag) { where.push('EXISTS (SELECT 1 FROM pintaslink_tags t WHERE t.link_id = id AND t.tag = ?)'); values.push(tag) }
  const zone = getSetting(sql, 'pintaslink.timezone') as Zone
  const from = params.get('from')
  const to = params.get('to')
  if (isDay(from)) { where.push('created_at >= ?'); values.push(new Date(dayStart(from, zone)).toISOString()) }
  if (isDay(to)) { where.push('created_at < ?'); values.push(new Date(dayStart(addDays(to, 1), zone)).toISOString()) }
  const page = listPage<Row>(sql, SOURCE, COLUMNS, LIST, state, { where: where.join(' AND '), params: values })
  return { total: page.total, items: page.items.map(toLink) }
}

export function getLink(sql: SqlStorage, id: number): Link | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${SOURCE} WHERE id = ?`, id).toArray()[0]
  return row ? toLink(row) : null
}

export const listTags = (sql: SqlStorage): string[] =>
  sql.exec<{ tag: string }>('SELECT DISTINCT tag FROM pintaslink_tags ORDER BY tag COLLATE NOCASE').toArray().map(row => row.tag)

/** What a visitor of `/code` gets: the link, 'gone' for one that is off or deleted, null for an unknown code. */
export function resolve(sql: SqlStorage, code: string): Resolved {
  const map = resolveMapOf(sql)
  if (map.has(code)) return map.get(code)!
  const row = sql.exec<{ id: number; destination: string; state: string; deleted_at: string | null }>(
    'SELECT id, destination, state, deleted_at FROM pintaslink_links WHERE code = ?', code).toArray()[0]
  const result: Resolved = !row ? null : row.deleted_at || row.state === 'off' ? 'gone' : { id: row.id, destination: row.destination }
  if (map.size >= MAX_RESOLVE_CACHE) map.clear()
  map.set(code, result)
  return result
}

/** A random code. Bytes past the last whole multiple of the alphabet are thrown away, so no character is favoured. */
export function randomCode(): string {
  const limit = 256 - (256 % CODE_ALPHABET.length)
  let code = ''
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH))) {
      if (byte < limit && code.length < CODE_LENGTH) code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
    }
  }
  return code
}

const taken = (sql: SqlStorage, code: string) => sql.exec('SELECT 1 FROM pintaslink_links WHERE code = ?', code).toArray().length > 0

/** The address short links start with, for callers outside a page (MCP): the setting, else the app's own MCP address. */
export const shortBase = (sql: SqlStorage) => getSetting(sql, 'pintaslink.baseUrl') || getSetting(sql, 'mcp.baseUrl').replace(/\/$/, '')

/** A link to this app's own short domain could lead to itself, over and over. `host` is the one the request came to. */
function ownAddress(sql: SqlStorage, destination: string, host: string): boolean {
  const base = shortBase(sql)
  const target = new URL(destination).host
  return target === host || (base !== '' && target === new URL(base).host)
}
const OWN = { error: 'Alamat tujuan tidak boleh di domain link pendek ini sendiri.', status: 400 } as const

function saveTags(sql: SqlStorage, id: number, tags: string[]) {
  sql.exec('DELETE FROM pintaslink_tags WHERE link_id = ?', id)
  for (const tag of tags) sql.exec('INSERT INTO pintaslink_tags (link_id, tag) VALUES (?, ?)', id, tag)
}

export function createLink(storage: DurableObjectStorage, input: LinkInput, host: string, nextCode = randomCode): LinkResult {
  const { sql } = storage
  if (ownAddress(sql, input.destination, host)) return OWN
  return storage.transactionSync((): LinkResult => {
    let code = input.code
    if (code) {
      if (taken(sql, code)) return { error: `Kode “${code}” sudah pernah dipakai. Pilih kode lain.`, status: 409 }
    } else {
      for (let tries = 0; !code && tries < 20; tries++) {
        const candidate = nextCode()
        if (!RESERVED_CODES.has(candidate) && !taken(sql, candidate)) code = candidate
      }
      if (!code) return { error: 'Gagal membuat kode otomatis. Coba lagi, atau isi kode sendiri.', status: 409 }
    }
    const now = new Date().toISOString()
    const { id } = sql.exec<{ id: number }>('INSERT INTO pintaslink_links (code, destination, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
      code, input.destination, input.title || hostOf(input.destination), now, now).one()
    saveTags(sql, id, input.tags)
    invalidateResolveCache(sql)
    return { link: getLink(sql, id)! }
  })
}

export function updateLink(storage: DurableObjectStorage, id: number, patch: LinkPatch, host: string): LinkResult {
  const { sql } = storage
  const current = getLink(sql, id)
  if (!current) return missing
  if (patch.destination !== undefined && ownAddress(sql, patch.destination, host)) return OWN
  return storage.transactionSync((): LinkResult => {
    const destination = patch.destination ?? current.destination
    const title = patch.title === undefined ? current.title : patch.title || hostOf(destination)
    sql.exec('UPDATE pintaslink_links SET destination = ?, title = ?, state = ?, qr_style = ?, updated_at = ? WHERE id = ?',
      destination, title, patch.state ?? current.state, JSON.stringify(patch.qr ?? current.qr), new Date().toISOString(), id)
    if (patch.tags) saveTags(sql, id, patch.tags)
    invalidateResolveCache(sql)
    return { link: getLink(sql, id)! }
  })
}

/** Removes everything but the code. */
export function deleteLink(storage: DurableObjectStorage, id: number): boolean {
  const { sql } = storage
  return storage.transactionSync(() => {
    const now = new Date().toISOString()
    const gone = sql.exec(`UPDATE pintaslink_links SET destination = '', title = '', state = 'off', qr_style = '{}', updated_at = ?, deleted_at = ?
      WHERE id = ? AND deleted_at IS NULL RETURNING id`, now, now, id).toArray().length > 0
    if (gone) {
      for (const table of ['tags', 'visits', 'daily', 'breakdown']) sql.exec(`DELETE FROM pintaslink_${table} WHERE link_id = ?`, id)
      invalidateResolveCache(sql)
    }
    return gone
  })
}

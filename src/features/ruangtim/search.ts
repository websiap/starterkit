// Search (SPEC "Search"): the FTS5 index (search-schema.ts) gives candidates ranked by bm25, titles weighted above
// bodies; each candidate then goes through the same scope check as opening the item (targets.ts), so secret items,
// rooms one is not in, and other people's direct messages never show. Runs inside the Durable Object.
import type { Failure } from './contract'
import { SEARCH_LIMITS, type SearchHit, type SearchPage } from './contract-search'
import type { Person } from './person'
import { asPerson, isFailure, roomScope, type Storage } from './scope'
import { SEARCH_KINDS, type SearchKind } from './search-schema'
import { roomLink, targetScope, type TargetType } from './targets'

/** Marks around matched words in snippets (control characters: never in stored text). */
export const MARK_START = '\u0002'
export const MARK_END = '\u0003'

/**
 * The FTS5 query for what a person typed: each word (letters and digits) as a quoted prefix, all required. Quotes keep
 * FTS5 operators (`OR`, `NEAR`, `*`, `-`) typed by people from meaning anything. Null when nothing is searchable.
 */
export function ftsQuery(input: string): string | null {
  const words = (input.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, SEARCH_LIMITS.words)
  return words.length ? words.map(word => `"${word}"*`).join(' ') : null
}

type Row = { rowid: number; kind: SearchKind; item_id: number; snippet: string; title: string }

/** A hit as `person` may see it, or null. */
function hitOf(sql: SqlStorage, person: Person, row: Row): SearchHit | null {
  if (row.kind === 'room') {
    const room = roomScope(sql, person, row.item_id)
    if (isFailure(room)) return null
    return { kind: 'room', id: row.item_id, title: room.name, where: null, snippet: row.snippet, link: roomLink(room.id), roomId: room.id, roomName: room.name }
  }
  const scope = targetScope(sql, person, row.kind as TargetType, row.item_id)
  if (isFailure(scope)) return null
  const roomName = scope.room?.name ?? null
  switch (row.kind) {
    case 'comment': return { kind: row.kind, id: row.item_id, title: scope.name, where: 'Komentar', snippet: row.snippet, link: scope.link, roomId: scope.room?.id ?? null, roomName }
    case 'message': {
      const chat = 'chat' in scope ? (scope as { chat: { title: string; room: unknown } }).chat : null
      return { kind: row.kind, id: row.item_id, title: chat ? (chat.room ? `Chat ${chat.title}` : `Pesan dengan ${chat.title}`) : 'Pesan', where: null, snippet: row.snippet, link: scope.link, roomId: scope.room?.id ?? null, roomName }
    }
    case 'checklist_item': {
      const card = sql.exec<{ name: string }>('SELECT c.name FROM rt_checklist_items i JOIN rt_cards c ON c.id = i.card_id WHERE i.id = ?', row.item_id).toArray()[0]
      return { kind: row.kind, id: row.item_id, title: row.title || scope.name, where: card ? `Ceklis di “${card.name}”` : null, snippet: row.snippet, link: scope.link, roomId: scope.room?.id ?? null, roomName }
    }
    case 'checkin_answer': return { kind: row.kind, id: row.item_id, title: scope.name, where: 'Jawaban', snippet: row.snippet, link: scope.link, roomId: scope.room?.id ?? null, roomName }
    default: return { kind: row.kind, id: row.item_id, title: row.title || scope.name, where: null, snippet: row.snippet, link: scope.link, roomId: scope.room?.id ?? null, roomName }
  }
}

/** The best hits for `query` that I may see, optionally of one kind and in one room. */
export function search(storage: Storage, userId: number, query: string, kind: SearchKind | null, roomId: number | null, limit: number): SearchPage | Failure {
  return asPerson(storage, userId, person => {
    const match = ftsQuery(query)
    if (!match) return { hits: [], more: false }
    const sql = storage.sql
    const take = Math.min(Math.max(1, limit), SEARCH_LIMITS.page)
    const rows = sql.exec<Row>(`SELECT rowid, kind, item_id, title,
        snippet(rt_search, -1, '${MARK_START}', '${MARK_END}', '…', ${SEARCH_LIMITS.snippetWords}) AS snippet
      FROM rt_search WHERE rt_search MATCH ? ${kind ? 'AND kind = ?' : ''}
      ORDER BY bm25(rt_search, 5.0, 1.0) LIMIT ?`, ...[match, ...(kind ? [kind] : []), SEARCH_LIMITS.candidates]).toArray()
    const hits: SearchHit[] = []
    let more = false
    for (const row of rows) {
      if (!(row.kind in SEARCH_KINDS)) continue
      const hit = hitOf(sql, person, row)
      if (!hit || (roomId !== null && hit.roomId !== roomId)) continue
      if (hits.length === take) { more = true; break }
      hits.push(hit)
    }
    return { hits, more }
  })
}

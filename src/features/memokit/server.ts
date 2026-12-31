import type { RpcContext } from '@/server/plugin'
import { getSetting } from '@/features/settings/read'
import {
  fail, isFailure, isId, normalize, parseMemory, parseSearch, sha256,
  type Failure, type Hit, type Hits, type Memory, type MemoryInput, type Search, type Tombstone,
} from './contract'
import { mask, protect } from './privacy'
import { syncLinks } from './knowledge'

type Row = Record<string, SqlStorageValue>
export function memoryRow(row: Row): Memory {
  const { tags_json, entities_json, pinned, normalized_hash, user_id, ...fields } = row
  return { ...fields, tags: JSON.parse(String(tags_json)), entities: JSON.parse(String(entities_json)), pinned: Boolean(pinned) } as Memory
}

const missing = () => fail('Memori tidak ditemukan.', 404)
function find(sql: SqlStorage, uid: number, id: number) {
  return isId(id) ? sql.exec('SELECT * FROM mk_memories WHERE user_id=? AND id=?', uid, id).toArray()[0] : undefined
}

const DAY = 86_400_000

/** An explicit read counts as an access at most once a day, so reading never costs more than one row write a day. `recall` never writes. */
export function getMemory({ sql }: RpcContext, uid: number, id: number) {
  const found = find(sql, uid, id)
  if (!found) return null
  const recent = Date.now() - Date.parse(String(found.last_accessed_at)) < DAY
  const row = recent ? found : sql.exec('UPDATE mk_memories SET access_count=access_count+1,last_accessed_at=? WHERE id=? AND user_id=? RETURNING *',
    new Date().toISOString(), id, uid).one()
  const documents = sql.exec<{slug: string; title: string}>(`SELECT d.slug,d.title FROM mk_documents d
    JOIN mk_doc_links l ON d.id=l.doc_id WHERE d.user_id=? AND l.memory_id=? ORDER BY d.title`, uid, id).toArray()
  return { ...memoryRow(row), documents }
}

export type PreparedMemory = MemoryInput & { normalized_hash: string; redacted: boolean }

// Hash before looking up mutable records. No database check may span the digest await.
async function prepareFields(ctx: RpcContext, input: unknown, partial: boolean) {
  const fields = parseMemory(input, partial)
  if (isFailure(fields)) return fields
  const clean = protect(fields, getSetting(ctx.sql, 'memokit.privacyMode'))
  if (isFailure(clean)) return clean
  const checked = clean.redacted ? parseMemory(clean.value, partial) : clean.value
  if (isFailure(checked)) return checked
  const hash = checked.content === undefined ? undefined : await sha256(normalize(checked.content))
  return { fields: checked, hash, redacted: clean.redacted }
}

export async function prepareMemory(ctx: RpcContext, input: unknown): Promise<PreparedMemory | Failure> {
  const prepared = await prepareFields(ctx, input, false)
  if (isFailure(prepared)) return prepared
  return {
    space_id: null, memory_type: 'fact', tags: [], entities: [], source: '', author: '', author_kind: 'human',
    importance: 0.5, pinned: false, ...prepared.fields, content: prepared.fields.content!,
    normalized_hash: prepared.hash!, redacted: prepared.redacted,
  }
}

function checkWrite(sql: SqlStorage, uid: number, value: PreparedMemory) {
  if (value.space_id !== null && !sql.exec('SELECT 1 FROM mk_spaces WHERE id=? AND user_id=?', value.space_id, uid).toArray().length) return fail('Ruang tidak ditemukan.', 404)
  if (sql.exec('SELECT 1 FROM mk_tombstones WHERE user_id=? AND normalized_hash=?', uid, value.normalized_hash).toArray().length) {
    return fail('Memori ini pernah ditolak dan ada di Daftar Tolak. Hapus dari Daftar Tolak terlebih dahulu jika ingin menyimpannya lagi.', 409)
  }
}

function bindings(m: PreparedMemory) {
  return [m.space_id, m.content, m.normalized_hash, m.memory_type, JSON.stringify(m.tags), JSON.stringify(m.entities),
    m.source, m.author, m.author_kind, m.importance, Number(m.pinned)]
}

export function insertMemory({ sql }: RpcContext, uid: number, value: PreparedMemory, times?: {created_at: string; updated_at: string; valid_from: string}) {
  const problem = checkWrite(sql, uid, value)
  if (problem) return problem
  const created = times?.created_at ?? new Date().toISOString()
  const row = sql.exec(`INSERT INTO mk_memories(user_id,space_id,content,normalized_hash,memory_type,tags_json,entities_json,
    source,author,author_kind,importance,pinned,created_at,updated_at,valid_from) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`,
    uid, ...bindings(value), created, times?.updated_at ?? created, times?.valid_from ?? created).one()
  syncLinks(sql, uid, Number(row.id), value.content)
  return { ...memoryRow(row), redacted: value.redacted }
}

export async function createMemory(ctx: RpcContext, uid: number, input: unknown) {
  const prepared = await prepareMemory(ctx, input)
  if (isFailure(prepared)) return prepared
  return ctx.storage.transactionSync(() => insertMemory(ctx, uid, prepared))
}

export async function updateMemory(ctx: RpcContext, uid: number, id: number, input: unknown) {
  const changes = await prepareFields(ctx, input, true)
  if (isFailure(changes)) return changes
  const { sql } = ctx
  return ctx.storage.transactionSync(() => {
    const current = find(sql, uid, id)
    if (!current) return missing()
    const value = { ...memoryRow(current), ...changes.fields, normalized_hash: changes.hash ?? String(current.normalized_hash), redacted: changes.redacted }
    const problem = checkWrite(sql, uid, value)
    if (problem) return problem
    const row = sql.exec(`UPDATE mk_memories SET space_id=?,content=?,normalized_hash=?,memory_type=?,tags_json=?,entities_json=?,
      source=?,author=?,author_kind=?,importance=?,pinned=?,updated_at=? WHERE id=? AND user_id=? RETURNING *`,
      ...bindings(value), new Date().toISOString(), id, uid).one()
    if (current.content !== value.content) syncLinks(sql, uid, id, value.content)
    return { ...memoryRow(row), redacted: value.redacted }
  })
}

export function forgetMemory({ sql, storage }: RpcContext, uid: number, id: number, reason?: string) {
  if (reason !== undefined && reason !== 'wrong') return fail('Alasan penghapusan tidak valid.')
  return storage.transactionSync(() => {
    const row = find(sql, uid, id)
    if (!row) return missing()
    let tombstone_id: number | undefined
    if (reason === 'wrong') {
      sql.exec(`INSERT OR IGNORE INTO mk_tombstones(user_id,normalized_hash,preview,created_at)
        VALUES(?,?,?,?)`, uid, row.normalized_hash, mask(String(row.content)).slice(0, 160), new Date().toISOString())
      tombstone_id = sql.exec<{ id: number }>('SELECT id FROM mk_tombstones WHERE user_id=? AND normalized_hash=?', uid, row.normalized_hash).one().id
    }
    sql.exec('UPDATE mk_memories SET valid_to=NULL,superseded_by=NULL WHERE user_id=? AND superseded_by=?', uid, id)
    sql.exec('DELETE FROM mk_memories WHERE id=? AND user_id=?', id, uid)
    return tombstone_id === undefined ? { deleted: true } : { deleted: true, tombstone_id }
  })
}

export function listTombstones({ sql }: RpcContext, uid: number) {
  return sql.exec<Tombstone>(`SELECT id,normalized_hash,preview,reason,created_at FROM mk_tombstones WHERE user_id=? ORDER BY id DESC`, uid).toArray()
}

export async function removeTombstone(ctx: RpcContext, uid: number, id: number, content?: string) {
  const prepared = content === undefined ? undefined : await prepareFields(ctx, { content }, false)
  if (prepared && isFailure(prepared)) return prepared
  if (!isId(id)) return fail('Entri Daftar Tolak tidak ditemukan.', 404)
  const deleted = prepared
    ? ctx.sql.exec('DELETE FROM mk_tombstones WHERE id=? AND user_id=? AND normalized_hash=? RETURNING id', id, uid, prepared.hash!).toArray()
    : ctx.sql.exec('DELETE FROM mk_tombstones WHERE id=? AND user_id=? RETURNING id', id, uid).toArray()
  if (!deleted.length) return fail('Entri Daftar Tolak tidak ditemukan.', 404)
  return { deleted: true }
}

export function stats({ sql }: RpcContext, uid: number) {
  return sql.exec<{memories: number; documents: number; spaces: number; tombstones: number}>(`SELECT
    (SELECT count(*) FROM mk_memories WHERE user_id=? AND valid_to IS NULL) memories,
    (SELECT count(*) FROM mk_documents WHERE user_id=?) documents,
    (SELECT count(*) FROM mk_spaces WHERE user_id=?) spaces,
    (SELECT count(*) FROM mk_tombstones WHERE user_id=?) tombstones`, uid, uid, uid, uid).one()
}

// Rank IDs first. Hydrate only the current page, and always constrain vector candidates again in SQLite.
function conditions(uid: number, s: Search, doc = false) {
  const where = [doc ? 'd.user_id=?' : 'm.user_id=?']
  const args: SqlStorageValue[] = [uid]
  if (s.space_id !== undefined) {
    where.push(doc ? 'd.space_id IS ?' : 'm.space_id IS ?')
    args.push(s.space_id)
  }
  if (!doc) {
    if (s.at) {
      where.push('m.valid_from<=? AND (m.valid_to IS NULL OR m.valid_to>?)')
      args.push(s.at, s.at)
    } else where.push('m.valid_to IS NULL')
    if (s.memory_type) { where.push('m.memory_type=?'); args.push(s.memory_type) }
    if (s.pinned !== undefined) { where.push('m.pinned=?'); args.push(Number(s.pinned)) }
    if (s.tag) { where.push('EXISTS(SELECT 1 FROM json_each(m.tags_json) WHERE value=?)'); args.push(s.tag) }
  }
  return { where: where.join(' AND '), args }
}

// Question and filler words of Indonesian and English. Joined by OR they match nearly every memory and bury the real keywords.
const STOPWORDS = new Set(`yang di ke dari dan atau untuk pada dengan ini itu apa siapa kapan bagaimana berapa kenapa mengapa dimana
  ada adalah akan saya aku kami kita anda juga sudah belum tidak bukan bisa dapat agar supaya karena jika kalau saat lalu
  mau ingin lagi sedang sangat sekali banget dong sih deh kok nih tuh lah saja aja hanya cuma telah
  the a an of to in on at for and or is are was were be what when where who how why did do does we i my our you your it that this about with from by`.split(/\s+/))

function match(query: string) {
  // Treat user input as literal tokens, not FTS operators, column selectors or prefix syntax.
  const words = [...new Set(query.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])]
  // A query made only of filler words keeps them: matching on those beats matching nothing.
  const keywords = words.filter(word => !STOPWORDS.has(word.toLowerCase()))
  return (keywords.length ? keywords : words).map(word => `"${word}"`).join(' OR ')
}

export function listMemories({ sql }: RpcContext, uid: number, input: unknown = {}) {
  const s = parseSearch(input, false)
  if (isFailure(s)) return s
  const { where, args } = conditions(uid, s)
  let from = `FROM mk_memories m WHERE ${where}`
  if (s.query) {
    const tokens = match(s.query)
    if (!tokens) return { items: [], total: 0 }
    from += ' AND m.id IN (SELECT rowid FROM mk_memories_fts WHERE mk_memories_fts MATCH ?)'
    args.push(tokens)
  }
  const limit = s.limit ?? 20
  const total = sql.exec<{total: number}>(`SELECT count(*) total ${from}`, ...args).one().total
  const rows = sql.exec(`SELECT m.* ${from} ORDER BY m.pinned DESC,m.updated_at DESC,m.id DESC LIMIT ? OFFSET ?`, ...args, limit, ((s.page ?? 1) - 1) * limit)
  return { total, items: rows.toArray().map(memoryRow) }
}

const includeDocs = (s: Search) => !s.memory_type && !s.tag && s.pinned === undefined
const chunkSource = 'mk_doc_chunks c JOIN mk_documents d ON d.id=c.doc_id AND d.user_id=c.user_id'

export function vectorHits({ sql }: RpcContext, uid: number, s: Search, ids: string[]): Hit[] {
  const result: Hit[] = []
  const memories: number[] = [], chunks: number[] = []
  for (const id of ids) {
    if (!/^[mc]:\d+$/.test(id)) continue
    const n = Number(id.slice(2))
    if (isId(n)) (id.startsWith('m:') ? memories : chunks).push(n)
  }
  if (memories.length) {
    const { where, args } = conditions(uid, s)
    const rows = sql.exec(`SELECT m.* FROM mk_memories m WHERE ${where} AND m.id IN (SELECT value FROM json_each(?))`, ...args, JSON.stringify(memories))
    for (const row of rows) result.push({ ...memoryRow(row), entity_type: 'memory' })
  }
  if (includeDocs(s) && chunks.length) {
    const { where, args } = conditions(uid, s, true)
    const rows = sql.exec<Extract<Hit, {entity_type: 'chunk'}>>(`SELECT 'chunk' entity_type,c.id,c.doc_id,d.slug,d.title,c.content,c.heading,d.space_id
      FROM ${chunkSource} WHERE ${where} AND c.id IN (SELECT value FROM json_each(?))`, ...args, JSON.stringify(chunks))
    for (const row of rows) result.push(row)
  }
  return result
}

export function searchFts(ctx: RpcContext, uid: number, input: unknown): Hits | Failure {
  const s = parseSearch(input)
  if (isFailure(s)) return s
  const tokens = match(s.query!)
  if (!tokens) return { items: [], total: 0, mode: 'fts' }
  const memory = conditions(uid, s)
  const args: SqlStorageValue[] = [tokens, ...memory.args]
  // bm25 scores of two tables are not comparable (each has its own term statistics), so merge by position within each table.
  let candidates = `SELECT 'm:'||m.id key,f.rank score,row_number() OVER (ORDER BY f.rank) pos FROM mk_memories_fts f JOIN mk_memories m ON m.id=f.rowid
    WHERE mk_memories_fts MATCH ? AND ${memory.where}`
  if (includeDocs(s)) {
    const doc = conditions(uid, s, true)
    candidates += ` UNION ALL SELECT 'c:'||c.id key,f.rank score,row_number() OVER (ORDER BY f.rank) pos FROM ${chunkSource} JOIN mk_doc_chunks_fts f ON f.rowid=c.id
      WHERE mk_doc_chunks_fts MATCH ? AND ${doc.where}`
    args.push(tokens, ...doc.args)
  }
  const limit = s.limit ?? 20
  const rows = ctx.sql.exec<{key: string; total: number}>(`SELECT key,count(*) OVER() total FROM (${candidates}) ORDER BY pos,score,key LIMIT ? OFFSET ?`,
    ...args, limit, ((s.page ?? 1) - 1) * limit).toArray()
  const ids = rows.map(row => row.key)
  const byId = new Map(vectorHits(ctx, uid, s, ids).map(hit => [(hit.entity_type === 'memory' ? 'm:' : 'c:') + hit.id, hit]))
  return { items: ids.map(id => byId.get(id)!), total: rows[0]?.total ?? 0, mode: 'fts' }
}

import type { RpcContext } from '@/server/plugin'
import { activeAccount } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import { fail, isFailure, isId, iso, object, only, sha256, type Failure } from './contract'
import { protect } from './privacy'
import { insertMemory, memoryRow, prepareMemory, type PreparedMemory } from './server'
import { createEdge, saveDoc, saveSpace } from './knowledge'

export type ApiKey = { id: number; name: string; key_prefix: string; scope: 'read' | 'write'; last_used_at: string | null; revoked_at: string | null; created_at: string }
const keyFields = 'id,name,key_prefix,scope,last_used_at,revoked_at,created_at'

export function listKeys({ sql }: RpcContext, uid: number) {
  return sql.exec<ApiKey>(`SELECT ${keyFields} FROM mk_api_keys WHERE user_id=? ORDER BY id DESC`, uid).toArray()
}

export async function createKey({ sql }: RpcContext, uid: number, input: unknown) {
  if (!object(input) || !only(input, ['name', 'scope']) || typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80) return fail('Nama kunci API wajib diisi (maksimal 80 karakter).')
  if (input.scope !== 'read' && input.scope !== 'write') return fail('Izin kunci API tidak valid.')
  const token = `mk_live_${Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')}`
  const hash = await sha256(token)
  const safe = protect(input.name.trim(), getSetting(sql, 'memokit.privacyMode'))
  if (isFailure(safe)) return safe
  if (safe.value.length > 80) return fail('Nama kunci API wajib diisi (maksimal 80 karakter).')
  const row = sql.exec<ApiKey>(`INSERT INTO mk_api_keys(user_id,name,key_prefix,key_hash,scope,created_at) VALUES(?,?,?,?,?,?) RETURNING ${keyFields}`,
    uid, safe.value, token.slice(0, 12), hash, input.scope, new Date().toISOString()).one()
  return { ...row, token, redacted: safe.redacted }
}

export function revokeKey({ sql }: RpcContext, uid: number, id: number) {
  return sql.exec('UPDATE mk_api_keys SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL RETURNING id', new Date().toISOString(), id, uid).toArray().length ? { deleted: true } : null
}

export async function authenticate({ sql }: RpcContext, token: string) {
  const invalid = fail('Kunci API tidak valid atau sudah dicabut.', 401)
  if (!/^mk_live_[a-f\d]{64}$/.test(token)) return invalid
  const hash = await sha256(token)
  const key = sql.exec<Pick<ApiKey, 'id' | 'scope' | 'last_used_at'> & { user_id: number }>(
    'SELECT id,user_id,scope,last_used_at FROM mk_api_keys WHERE key_hash=? AND revoked_at IS NULL', hash).toArray()[0]
  if (!key) return invalid
  const user = activeAccount(sql, key.user_id)?.user
  if (!user || user.must_change_password) return invalid
  if (!key.last_used_at || Date.parse(key.last_used_at) + 60_000 <= Date.now()) {
    sql.exec('UPDATE mk_api_keys SET last_used_at=? WHERE id=?', new Date().toISOString(), key.id)
  }
  return { user, scope: key.scope }
}

const sources = {
  space: 'mk_spaces', document: 'mk_documents', memory: 'mk_memories', edge: 'mk_edges', tombstone: 'mk_tombstones',
} as const
type Kind = keyof typeof sources

// One cursor per table. Yield complete lines without building a second in-memory copy of the collection.
export function exportData({ sql }: RpcContext, uid: number) {
  function* lines() {
    const encoder = new TextEncoder()
    for (const type of Object.keys(sources) as Kind[]) {
      for (const row of sql.exec(`SELECT * FROM ${sources[type]} WHERE user_id=? ORDER BY id`, uid)) {
        const { user_id, ...fields } = row
        const data = type === 'memory' ? memoryRow(row) : fields
        yield encoder.encode(JSON.stringify({ type, data }) + '\n')
      }
    }
  }
  const iterator = lines()
  return new ReadableStream<Uint8Array>({
    type: 'bytes',
    pull(controller) {
      const next = iterator.next()
      if (next.done) controller.close()
      else controller.enqueue(next.value)
    },
  })
}

type Entry = { line: number; data: Record<string, unknown>; prepared?: PreparedMemory }
class ImportFailure extends Error {
  constructor(readonly failure: Failure) { super(failure.error) }
}

export async function importData(ctx: RpcContext, uid: number, input: unknown) {
  if (!object(input) || !only(input, ['jsonl']) || typeof input.jsonl !== 'string' || !input.jsonl.trim() || new TextEncoder().encode(input.jsonl).byteLength > 512 * 1024) return fail('Berkas impor tidak valid atau melebihi 512 KiB.')
  const groups: Record<Kind, Entry[]> = { space: [], memory: [], document: [], edge: [], tombstone: [] }
  const malformed = (line: number) => fail(`Baris impor ke-${line} tidak valid.`)
  const spaceIds = new Map<number, number>(), memoryIds = new Map<number, number>()
  const mode = getSetting(ctx.sql, 'memokit.privacyMode')
  let redacted = false
  for (const [index, text] of input.jsonl.split(/\r?\n/).entries()) {
    if (!text.trim()) continue
    const line = index + 1
    let row: unknown
    try { row = JSON.parse(text) } catch { return malformed(line) }
    if (!object(row) || !only(row, ['type', 'data']) || typeof row.type !== 'string' || !Object.hasOwn(groups, row.type) || !object(row.data)) return malformed(line)
    const kind = row.type as Kind
    const data = row.data
    if (data.id !== undefined && !isId(data.id) || data.space_id != null && !isId(data.space_id)) return malformed(line)
    for (const key of ['created_at', 'updated_at', 'valid_from', 'valid_to', 'last_accessed_at']) if (data[key] != null && !iso(data[key])) return malformed(line)
    const entry: Entry = { line, data }
    if (kind === 'memory') {
      const { id, created_at, updated_at, valid_from, valid_to, superseded_by, access_count, decay_score, last_accessed_at, ...fields } = data
      if (valid_from && valid_to && String(valid_from) > String(valid_to)) return malformed(line)
      const prepared = await prepareMemory(ctx, fields)
      if (isFailure(prepared)) return prepared
      redacted ||= prepared.redacted
      entry.prepared = prepared
    }
    groups[kind].push(entry)
  }
  const { sql } = ctx
  const stamp = new Date().toISOString()
  let imported = 0, skipped = 0
  function reject(failure: Failure): never { throw new ImportFailure(failure) }
  function mappedSpace(entry: Entry) {
    const id = entry.data.space_id
    return id == null ? null : spaceIds.get(Number(id)) ?? reject(malformed(entry.line))
  }
  // All asynchronous digests are ready; a failed relation or tombstone rolls back the entire import.
  try {
    return ctx.storage.transactionSync(() => {
      for (const { line, data } of groups.tombstone) {
        const { normalized_hash, preview, reason = 'wrong', created_at = stamp } = data
        if (!only(data, ['id', 'normalized_hash', 'preview', 'reason', 'created_at']) || typeof normalized_hash !== 'string' || !/^[a-f\d]{64}$/.test(normalized_hash) || typeof preview !== 'string' || typeof reason !== 'string') reject(malformed(line))
        const safe = protect({ preview, reason }, mode)
        if (isFailure(safe)) reject(safe)
        if (safe.value.preview.length > 160 || safe.value.reason.length > 200) reject(malformed(line))
        redacted ||= safe.redacted
        const saved = sql.exec(`INSERT INTO mk_tombstones(user_id,normalized_hash,preview,reason,created_at) VALUES(?,?,?,?,?)
          ON CONFLICT(user_id,normalized_hash) DO NOTHING RETURNING id`, uid, normalized_hash, safe.value.preview, safe.value.reason, created_at).toArray()
        if (saved.length) imported++; else skipped++
      }
      for (const { line, data } of groups.space) {
        const { id, created_at, updated_at, ...fields } = data
        if (typeof fields.slug !== 'string' || isId(id) && spaceIds.has(id)) reject(malformed(line))
        let destination = sql.exec<{id:number}>('SELECT id FROM mk_spaces WHERE user_id=? AND slug=?', uid, fields.slug).toArray()[0]?.id
        if (destination) skipped++
        else {
          const saved = saveSpace(ctx, uid, fields)
          if (isFailure(saved)) reject(saved)
          redacted ||= saved.redacted
          destination = saved.id
          sql.exec('UPDATE mk_spaces SET created_at=?,updated_at=? WHERE id=?', created_at ?? stamp, updated_at ?? stamp, destination)
          imported++
        }
        if (isId(id)) spaceIds.set(id, destination)
      }
      for (const entry of groups.document) {
        const { id, created_at, updated_at, ...fields } = entry.data
        if (typeof fields.slug !== 'string') reject(malformed(entry.line))
        if (sql.exec('SELECT 1 FROM mk_documents WHERE user_id=? AND slug=?', uid, fields.slug).toArray().length) { skipped++; continue }
        const saved = saveDoc(ctx, uid, { ...fields, space_id: mappedSpace(entry) })
        if (isFailure(saved)) reject(saved)
        redacted ||= saved.redacted
        sql.exec('UPDATE mk_documents SET created_at=?,updated_at=? WHERE id=?', created_at ?? stamp, updated_at ?? stamp, saved.id)
        imported++
      }
      const inserted = new Set<number>()
      for (const entry of groups.memory) {
        const value = entry.prepared!
        const { id, created_at, updated_at, valid_from } = entry.data
        if (isId(id) && memoryIds.has(id)) reject(malformed(entry.line))
        const found = sql.exec<{id:number}>('SELECT id FROM mk_memories WHERE user_id=? AND normalized_hash=? ORDER BY id LIMIT 1', uid, value.normalized_hash).toArray()[0]
        if (found) {
          if (isId(id)) memoryIds.set(id, found.id)
          skipped++
          continue
        }
        value.space_id = mappedSpace(entry)
        const saved = insertMemory(ctx, uid, value, { created_at: String(created_at ?? stamp), updated_at: String(updated_at ?? stamp), valid_from: new Date(String(valid_from ?? created_at ?? stamp)).toISOString() })
        if (isFailure(saved)) reject(saved)
        if (isId(id)) memoryIds.set(id, saved.id)
        inserted.add(saved.id)
        imported++
      }
      for (const { line, data } of groups.edge) {
        const { id, created_at, from_id, to_id, relation, weight } = data
        if (!only(data, ['id','created_at','from_id','to_id','relation','weight']) || !isId(from_id) || !isId(to_id) || typeof relation !== 'string') reject(malformed(line))
        const from = memoryIds.get(from_id), to = memoryIds.get(to_id)
        if (!from || !to) reject(malformed(line))
        if (from === to || sql.exec('SELECT 1 FROM mk_edges WHERE user_id=? AND from_id=? AND to_id=? AND relation=?', uid, from, to, relation).toArray().length) { skipped++; continue }
        const saved = createEdge(ctx, uid, { from_id: from, to_id: to, relation, weight })
        if (isFailure(saved)) reject(saved)
        if (created_at) sql.exec('UPDATE mk_edges SET created_at=? WHERE id=?', created_at, saved.id)
        imported++
      }
      for (const { line, data } of groups.memory) {
        const destination = memoryIds.get(Number(data.id))
        if (!destination || !inserted.delete(destination)) continue
        const { valid_to, updated_at, decay_score = 0.5, access_count = 0, last_accessed_at } = data
        if (typeof decay_score !== 'number' || decay_score < 0 || decay_score > 1 || typeof access_count !== 'number' || !Number.isSafeInteger(access_count) || access_count < 0) reject(malformed(line))
        sql.exec(`UPDATE mk_memories SET valid_to=coalesce(?,valid_to),updated_at=coalesce(?,updated_at),decay_score=?,access_count=?,last_accessed_at=? WHERE id=?`,
          valid_to ? new Date(String(valid_to)).toISOString() : null, updated_at ?? null, decay_score, access_count, last_accessed_at ?? null, destination)
      }
      return { imported, skipped, redacted }
    })
  } catch (error) {
    if (error instanceof ImportFailure) return error.failure
    throw error
  }
}

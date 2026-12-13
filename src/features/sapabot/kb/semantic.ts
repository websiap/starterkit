// Hybrid KB search (FTS5 + optional Vectorize) and incremental vector synchronization.
import { getSetting } from '@/features/settings/read'
import { database } from '@/server/db'
import type { KbSearchHit, SemanticStatus } from '../contract'
import { fuseRanked } from './docs'
import { documentText, vectorStore } from './vectors'

export interface PendingVectorWork {
  deletes: number[]
  upserts: { id: number; heading: string; content: string }[]
}

/** DB-side helpers (run inside Durable Object `Db`). */
export function getSemanticStatus(sql: SqlStorage, env: Cloudflare.Env): SemanticStatus {
  const enabled = getSetting(sql, 'sapabot.semanticSearch')
  const totalChunks = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_kb_chunks').toArray()[0]?.n ?? 0
  const indexedChunks = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_chunk_vectors').toArray()[0]?.n ?? 0
  const pendingDeletes = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_vector_deletes').toArray()[0]?.n ?? 0
  return {
    enabled,
    bindingsReady: vectorStore(env) !== null,
    totalChunks,
    indexedChunks,
    pendingDeletes,
  }
}

export function getPendingVectors(sql: SqlStorage, batchSize = 32): PendingVectorWork {
  const deletes = sql
    .exec<{ chunk_id: number }>('SELECT chunk_id FROM sb_vector_deletes LIMIT ?', batchSize)
    .toArray()
    .map(r => r.chunk_id)
  const upserts = sql
    .exec<{ id: number; heading: string; content: string }>(
      `SELECT c.id, c.heading, c.content
       FROM sb_kb_chunks c
       LEFT JOIN sb_chunk_vectors v ON v.chunk_id = c.id
       WHERE v.chunk_id IS NULL
       ORDER BY c.id
       LIMIT ?`,
      batchSize,
    )
    .toArray()
  return { deletes, upserts }
}

export function markVectorsSynced(sql: SqlStorage, chunkIds: number[]) {
  const now = Date.now()
  for (const id of chunkIds) {
    sql.exec(
      'INSERT INTO sb_chunk_vectors (chunk_id, indexed_at) VALUES (?, ?) ON CONFLICT(chunk_id) DO UPDATE SET indexed_at = excluded.indexed_at',
      id,
      now,
    )
  }
}

export function clearVectorDeletes(sql: SqlStorage, chunkIds: number[]) {
  for (const id of chunkIds) {
    sql.exec('DELETE FROM sb_vector_deletes WHERE chunk_id = ?', id)
  }
}

export function resetVectorState(sql: SqlStorage) {
  sql.exec('DELETE FROM sb_chunk_vectors')
}

/** Worker-side sync: pushes pending deletes & unindexed chunks to Vectorize in batches. */
export async function syncVectors(env: Cloudflare.Env, maxBatches = 10): Promise<{ upserted: number; deleted: number }> {
  const store = vectorStore(env)
  if (!store) throw new Error('Binding Workers AI dan Vectorize belum aktif di environment ini.')

  const db = database(env)
  let upserted = 0
  let deleted = 0

  for (let i = 0; i < maxBatches; i++) {
    const work = await db.sapabotVectorPending(32)
    if (work.deletes.length === 0 && work.upserts.length === 0) break

    if (work.deletes.length > 0) {
      await store.remove(work.deletes)
      await db.sapabotClearVectorDeletes(work.deletes)
      deleted += work.deletes.length
    }

    if (work.upserts.length > 0) {
      const texts = work.upserts.map(u => documentText(u.heading, u.content))
      const embeddings = await store.embed(texts, 'document')
      await store.upsert(work.upserts.map((u, idx) => ({ id: u.id, values: embeddings[idx]! })))
      await db.sapabotMarkVectorsSynced(work.upserts.map(u => u.id))
      upserted += work.upserts.length
    }
  }

  return { upserted, deleted }
}

/**
 * Worker-side hybrid KB search: always runs FTS5; when semantic search is enabled and
 * Vectorize is reachable, fuses FTS5 and semantic rankings via RRF.
 */
export async function hybridSearchKb(env: Cloudflare.Env, query: string, limit = 5): Promise<KbSearchHit[]> {
  const db = database(env)
  const [ftsHits, status] = await Promise.all([
    db.sapabotSearchKbFts(query, limit * 2),
    db.sapabotSemanticStatus(),
  ])

  const store = status.enabled ? vectorStore(env) : null
  if (!store || status.indexedChunks === 0) {
    return ftsHits.slice(0, limit)
  }

  try {
    const [vec] = await store.embed([query], 'query')
    if (!vec) return ftsHits.slice(0, limit)
    const matches = await store.query(vec, limit * 2)
    const fusedIds = fuseRanked(
      ftsHits.map(h => h.chunkId),
      matches.map(m => m.id),
      limit,
    )
    if (fusedIds.length === 0) return ftsHits.slice(0, limit)
    const chunks = await db.sapabotGetKbChunks(fusedIds)
    const vectorScores = new Map(matches.map(m => [m.id, m.score]))
    return chunks.map(c => ({
      ...c,
      score: Math.max(c.score, Number((vectorScores.get(c.chunkId) ?? 0).toFixed(3))),
    }))
  } catch (err) {
    console.warn('[sapabot/kb] semantic search fallback to FTS5:', err)
    return ftsHits.slice(0, limit)
  }
}

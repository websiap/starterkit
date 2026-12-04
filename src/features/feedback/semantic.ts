// Semantic search's side in `Db` (docs/feedback/PLAN.md, "Phase 5c"): the switch, the `vector_sync` job that keeps the
// Vectorize index in step with `fb_chunks`, and resolving the chunks a vector query found. The index holds one vector
// per chunk, under the chunk's id; `fb_chunk_vectors` lists those it holds and `fb_vector_deletes` those to remove
// (triggers fill it when a chunk goes, and put the job in `fb_jobs`). Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import type { ChunkHit, HelpScope, SemanticStatus } from './contract'
import { ARTICLE_JOINS, visibleArticle } from './help'
import { plainText } from './markdown'
import { documentText, vectorStore } from './vectors'

/** Chunks embedded per step (one Workers AI call), and vectors removed per step. */
const EMBED_BATCH = 20
const DELETE_BATCH = 500

type StateRow = { enabled: number; error: string | null; error_at: number | null; synced_at: number | null }

export function semanticStatus(sql: SqlStorage): SemanticStatus {
  const state = sql.exec<StateRow>('SELECT enabled, error, error_at, synced_at FROM fb_semantic WHERE id = 1').one()
  const count = (query: string) => sql.exec<{ n: number }>(query).one().n
  return {
    enabled: state.enabled === 1,
    chunks: count('SELECT count(*) AS n FROM fb_chunks'),
    indexed: count('SELECT count(*) AS n FROM fb_chunk_vectors'),
    deletes: count('SELECT count(*) AS n FROM fb_vector_deletes'),
    error: state.error,
    error_at: state.error_at,
    synced_at: state.synced_at,
  }
}

export const semanticEnabled = (sql: SqlStorage) => sql.exec<{ enabled: number }>('SELECT enabled FROM fb_semantic WHERE id = 1').one().enabled === 1

/** Runs the `vector_sync` job now, with fresh retries (an admin's action should not wait for an earlier failure's). */
const queueSync = (sql: SqlStorage) => {
  sql.exec("DELETE FROM fb_jobs WHERE kind = 'vector_sync'")
  sql.exec("INSERT INTO fb_jobs (kind, run_at) VALUES ('vector_sync', 0)")
}

/**
 * Turns semantic search on (every chunk gets embedded) or off (every vector is removed, so the index stops counting
 * against the account's allowance).
 */
export function setSemantic(storage: DurableObjectStorage, enabled: boolean): SemanticStatus {
  const { sql } = storage
  storage.transactionSync(() => {
    sql.exec('UPDATE fb_semantic SET enabled = ?, error = NULL, error_at = NULL WHERE id = 1', enabled ? 1 : 0)
    if (!enabled) {
      sql.exec('INSERT OR IGNORE INTO fb_vector_deletes (chunk_id) SELECT chunk_id FROM fb_chunk_vectors')
      sql.exec('DELETE FROM fb_chunk_vectors')
    }
    queueSync(sql)
  })
  return semanticStatus(sql)
}

/**
 * Embeds every chunk again (after a restore, or a model change): the index overwrites vectors by id. Vectors of chunks
 * deleted while nothing recorded them (before a restore) stay; searches skip them.
 */
export function rebuildSemantic(storage: DurableObjectStorage): SemanticStatus {
  const { sql } = storage
  storage.transactionSync(() => {
    sql.exec('DELETE FROM fb_chunk_vectors')
    sql.exec('UPDATE fb_semantic SET error = NULL, error_at = NULL WHERE id = 1')
    if (semanticEnabled(sql)) queueSync(sql)
  })
  return semanticStatus(sql)
}

type ChunkRow = { id: number; product_id: number; heading: string; text: string }

/**
 * One step of the `vector_sync` job: removes up to 500 vectors, then embeds and stores up to 20 chunks the index lacks
 * (while the switch is on). The job stays while work is left. A failure is recorded for the admin page and retried by
 * the alarm (three times; the next change starts it again).
 */
export async function syncStep(ctx: RpcContext) {
  const { sql } = ctx
  const batch = await ctx.write(() => ({
    deletes: sql.exec<{ chunk_id: number }>('SELECT chunk_id FROM fb_vector_deletes ORDER BY chunk_id LIMIT ?', DELETE_BATCH).toArray().map(row => row.chunk_id),
    chunks: semanticEnabled(sql)
      ? sql.exec<ChunkRow>(`SELECT ch.id, ch.product_id, ch.heading, ch.text FROM fb_chunks ch LEFT JOIN fb_chunk_vectors v ON v.chunk_id = ch.id
          WHERE v.chunk_id IS NULL ORDER BY ch.id LIMIT ?`, EMBED_BATCH).toArray()
      : [],
  }))
  const store = vectorStore(ctx.env)
  try {
    if (!store) throw new Error('Worker ini tidak punya binding Workers AI dan Vectorize.')
    // Removals first: a chunk id SQLite reuses may be in both lists, and its new vector must survive.
    await store.remove(batch.deletes)
    if (batch.chunks.length) {
      const values = await store.embed(batch.chunks.map(chunk => documentText(chunk.heading, chunk.text)), 'document')
      await store.upsert(batch.chunks.map((chunk, index) => ({ id: chunk.id, productId: chunk.product_id, values: values[index]! })))
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500)
    await ctx.write(() => sql.exec('UPDATE fb_semantic SET error = ?, error_at = ? WHERE id = 1', message, Date.now()))
    throw error
  }
  await ctx.write(() => ctx.storage.transactionSync(() => {
    for (const id of batch.deletes) sql.exec('DELETE FROM fb_vector_deletes WHERE chunk_id = ?', id)
    const enabled = semanticEnabled(sql)
    for (const chunk of batch.chunks) {
      // A chunk changed, removed, or turned off meanwhile: the vector just stored is stale, so it goes too.
      const same = enabled && sql.exec('SELECT 1 FROM fb_chunks WHERE id = ? AND product_id = ? AND heading = ? AND text = ?',
        chunk.id, chunk.product_id, chunk.heading, chunk.text).toArray().length > 0
      if (same) sql.exec('INSERT OR REPLACE INTO fb_chunk_vectors (chunk_id, product_id) VALUES (?, ?)', chunk.id, chunk.product_id)
      else sql.exec('INSERT OR IGNORE INTO fb_vector_deletes (chunk_id) VALUES (?)', chunk.id)
    }
    sql.exec('UPDATE fb_semantic SET error = NULL, error_at = NULL, synced_at = ? WHERE id = 1', Date.now())
    const left = sql.exec('SELECT 1 FROM fb_vector_deletes LIMIT 1').toArray().length > 0
      || (enabled && sql.exec('SELECT 1 FROM fb_chunks ch LEFT JOIN fb_chunk_vectors v ON v.chunk_id = ch.id WHERE v.chunk_id IS NULL LIMIT 1').toArray().length > 0)
    if (left) sql.exec("UPDATE fb_jobs SET run_at = 0, attempts = 0, last_error = NULL WHERE kind = 'vector_sync'")
    else sql.exec("DELETE FROM fb_jobs WHERE kind = 'vector_sync'")
  }))
}

type ArticleRow = { chunk_id: number; article_id: number; title: string; heading: string; text: string }
type PageRow = { chunk_id: number; page_id: number; url: string; title: string; heading: string; text: string }

/**
 * The chunks `ids` (from a vector query, best first) that the AI may read for this product: articles as the keyword
 * search shows them to `scope`, pages that were read. Unknown ids (a vector whose chunk is gone) are skipped.
 */
export function chunkHits(sql: SqlStorage, productId: number, ids: number[], scope: HelpScope = 'ai'): ChunkHit[] {
  const wanted = [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, 100)
  if (!wanted.length) return []
  const list = wanted.map(() => '?').join(', ')
  const articles = sql.exec<ArticleRow>(`SELECT ch.id AS chunk_id, a.id AS article_id, a.title, ch.heading, ch.text
    FROM fb_chunks ch JOIN fb_articles a ON a.id = ch.source_id AND ch.source = 'article' ${ARTICLE_JOINS}
    WHERE ch.id IN (${list}) AND ch.product_id = ? AND a.product_id = ? ${visibleArticle(scope)}`, ...wanted, productId, productId).toArray()
  const pages = sql.exec<PageRow>(`SELECT ch.id AS chunk_id, p.id AS page_id, p.url, p.title, ch.heading, ch.text
    FROM fb_chunks ch JOIN fb_web_pages p ON p.id = ch.source_id AND ch.source = 'web' JOIN fb_products pr ON pr.id = p.product_id
    WHERE ch.id IN (${list}) AND ch.product_id = ? AND p.product_id = ? AND pr.archived_at IS NULL`, ...wanted, productId, productId).toArray()
  const found = new Map<number, ChunkHit>()
  for (const { text, ...row } of articles) found.set(row.chunk_id, { ...row, source: 'article', excerpt: plainText(text, 240) })
  for (const { text, ...row } of pages) found.set(row.chunk_id, { ...row, source: 'web', excerpt: plainText(text, 240) })
  return wanted.flatMap(id => found.get(id) ?? [])
}

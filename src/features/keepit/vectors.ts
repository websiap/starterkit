// Search by meaning (docs/keepit/SPEC.md, "Semantic search"): one vector per bookmark in the Vectorize index `VECTORS`,
// under the bookmark's id and in its owner's namespace. indexBookmark clears `embedding_status` when words change; the
// `embed` job then stores a new vector, and `delete_vector` (queued by a trigger) removes those of deleted bookmarks. All
// of it runs inside the Durable Object, except `similarTo`, which runs in the Worker.
import type { RpcContext } from '@/server/plugin'
import { isExhausted, isOn, recordError, tomorrow } from './ai'
import { queueJob } from './jobs'
import { documentText, embed, problem, queryText, type Answer } from './model'

/** Of a bookmark's text: its beginning tells what it is about. */
const TEXT_MAX = 4000
/** Bookmarks per call. */
const BATCH = 20
/** Tags, summary, and article come one after the other: one vector for all of them. */
const SETTLE_MS = 30_000
const LEASE_MS = 120_000
const HOUR = 60 * 60_000

const namespace = (userId: number) => `u${userId}`

/** The same words as the partial index (schema.ts). */
const STALE = "embedding_status IS NOT 'success'"
const isStale = (sql: SqlStorage) => sql.exec(`SELECT 1 FROM kp_bookmarks WHERE ${STALE} LIMIT 1`).toArray().length !== 0
const isQueued = (sql: SqlStorage) => sql.exec("SELECT 1 FROM kp_jobs WHERE kind = 'embed'").toArray().length !== 0

/** After any write: has vectors made if some are missing, also those from before the AI was turned on. */
export function queueEmbed(sql: SqlStorage, delay = SETTLE_MS) {
  if (isOn(sql) && !isQueued(sql) && isStale(sql)) queueJob(sql, 'embed', 'next', Date.now() + delay)
}

type Row = { id: string; user_id: number; title: string; body: string }

/** What a bookmark says. The private note is left out: it is never sent to a model. */
const nextRows = (sql: SqlStorage) => sql.exec<Row>(`SELECT b.id, b.user_id, substr(coalesce(b.title, l.title, a.file_name, l.url, 'none'), 1, 300) AS title,
    concat_ws(char(10), (SELECT group_concat(t.name, ', ') FROM kp_bookmark_tags bt JOIN kp_tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id),
      substr(l.description, 1, 1000), b.summary, substr(x.text, 1, ${TEXT_MAX}), substr(r.text, 1, ${TEXT_MAX}), substr(f.text, 1, ${TEXT_MAX})) AS body
  FROM (SELECT * FROM kp_bookmarks WHERE ${STALE} ORDER BY created_at DESC LIMIT ${BATCH}) b
    LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id LEFT JOIN kp_articles r ON r.bookmark_id = b.id
    LEFT JOIN kp_assets a ON a.bookmark_id = b.id AND a.type = 'bookmarkAsset' LEFT JOIN kp_asset_texts f ON f.bookmark_id = b.id`).toArray()

async function store(env: Cloudflare.Env, rows: Row[]): Promise<Answer<null>> {
  const vectors = await embed(env, rows.map(row => documentText(row.title, row.body)))
  if (!vectors.ok) return vectors
  try {
    await env.VECTORS.upsert(rows.map((row, index) => ({ id: row.id, namespace: namespace(row.user_id), values: vectors.value[index]! })))
    return { ok: true, value: null }
  } catch (error) { return problem(`Vectorize: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500)) }
}

/** Runs the `embed` job: one batch, and again at once while more are left. */
export async function embedDue(ctx: RpcContext) {
  const { sql } = ctx
  const due = () => sql.exec<{ attempts: number }>("SELECT attempts FROM kp_jobs WHERE kind = 'embed' AND run_at <= ?", Date.now()).toArray()[0]
  if (!due()) return
  const again = (at: number, attempts: number) => sql.exec("UPDATE kp_jobs SET run_at = ?, attempts = ? WHERE kind = 'embed'", at, attempts)
  const batch = await ctx.write(() => {
    const job = due()
    if (!job) return null
    if (isExhausted(sql) && isOn(sql)) { again(tomorrow(), 0); return null }
    const rows = isOn(sql) ? nextRows(sql) : []
    if (!rows.length) { sql.exec("DELETE FROM kp_jobs WHERE kind = 'embed'"); return null }
    again(Date.now() + LEASE_MS, job.attempts + 1)
    // `pending`: being read now. A change clears it, so that bookmark comes again. `has_vector`: from here on, there may be one.
    sql.exec("UPDATE kp_bookmarks SET embedding_status = 'pending', has_vector = 1 WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(rows.map(row => row.id)))
    return { rows, attempts: job.attempts }
  })
  if (!batch) return
  const result = await store(ctx.env, batch.rows)
  await ctx.write(() => {
    if (!result.ok) {
      recordError(sql, result)
      // Never given up: what fails is the service, not a bookmark.
      return again(result.exhausted ? tomorrow() : Date.now() + Math.min(SETTLE_MS * 2 ** Math.min(batch.attempts, 10), HOUR), result.exhausted ? 0 : batch.attempts + 1)
    }
    sql.exec("UPDATE kp_bookmarks SET embedding_status = 'success' WHERE embedding_status = 'pending' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(batch.rows.map(row => row.id)))
    if (isStale(sql)) again(Date.now(), 0)
    else sql.exec("DELETE FROM kp_jobs WHERE kind = 'embed'")
  })
}

export const countStale = (sql: SqlStorage) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM kp_bookmarks WHERE ${STALE}`).one().n

/** Makes every vector again: a restored backup says they are there, but another Worker's index does not have them. */
export function rebuildVectors(sql: SqlStorage) {
  if (!isOn(sql)) return
  sql.exec("UPDATE kp_bookmarks SET embedding_status = NULL WHERE embedding_status = 'success'")
  sql.exec("DELETE FROM kp_jobs WHERE kind = 'embed'")
  queueEmbed(sql, 0)
}

// ---- In the Worker

/** As many as Vectorize gives at once. */
const HITS = 100
/** Below this, a bookmark is about something else. A first guess: the real model has to show it. */
const SCORE_MIN = 0.3
/** Somebody is waiting for the answer. */
const QUERY_TIMEOUT_MS = 8000

/** Vectors of the last searches: the app asks again for each page, and while somebody types. */
const queries = new Map<string, number[]>()

/** The user's bookmarks closest to a text, the closest first. Null when a model or the index does not answer. */
export async function similarTo(env: Cloudflare.Env, userId: number, text: string): Promise<string[] | null> {
  try {
    let values = queries.get(text)
    if (!values) {
      const answer = await embed(env, [queryText(text)], QUERY_TIMEOUT_MS)
      if (!answer.ok) throw new Error(answer.error)
      values = answer.value[0]!
      if (queries.size >= 50) queries.delete(queries.keys().next().value!)
      queries.set(text, values)
    }
    const { matches } = await env.VECTORS.query(values, { topK: HITS, namespace: namespace(userId) })
    return matches.filter(match => match.score >= SCORE_MIN).map(match => match.id)
  } catch (error) {
    console.warn('Searching by meaning failed', error)
    return null
  }
}

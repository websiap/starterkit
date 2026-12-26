import { getSetting } from '@/features/settings/read'
import type { RpcContext } from '@/server/plugin'
import { fail, isFailure, parseSearch, sha256, type Failure, type Hit, type Hits, type Memory } from './contract'
import { orphans, rebuildLinks } from './knowledge'
import { searchFts, vectorHits } from './server'
import { mask, protect } from './privacy'
import { documentText, vectorStore, type VectorStore } from './vectors'

/** Vectorize returns its top-K neighbours, relevant or not; `memokit.semanticMinScore` drops the noise. */
const TOP_K = 50
/** Type, tag and pin filters run in SQLite after Vectorize answers, so a filtered query asks for more neighbours. */
const FILTERED_TOP_K = 100
const BATCH_SIZE = 32
const MAX_BATCHES = 10
/** Ids removed per call while the index is emptied. */
const SWEEP_SIZE = 100
const DAY = 86_400_000
const rows = <T extends Record<string, SqlStorageValue>>(ctx: RpcContext, query: string, ...args: (string | number | null)[]) => ctx.sql.exec<T>(query, ...args).toArray()
type PendingRow = { vector_id: string; user_id: number; space_id: number | null; entity_type: 'memory' | 'chunk'; entity_id: number; content: string; heading: string }
type PendingItem = PendingRow & { id: string; content_hash: string; embedding_text: string }
type Run = { id: number }

// One DO may receive an alarm while a manual sync is in flight.
const activeSync = new WeakMap<SqlStorage, Promise<unknown>>()
function serialized<T>(sql: SqlStorage, run: () => Promise<T>): Promise<T> {
  const current = (activeSync.get(sql) ?? Promise.resolve()).catch(() => {}).then(run)
  activeSync.set(sql, current)
  void current.finally(() => { if (activeSync.get(sql) === current) activeSync.delete(sql) }).catch(() => {})
  return current
}

function startRun(ctx: RpcContext, uid: number, kind: 'vector_sync' | 'dream_cycle'): Run {
  const started = new Date().toISOString()
  const id = ctx.sql.exec<{ id: number }>(`INSERT INTO mk_maintenance_runs (user_id,kind,status,summary_json,started_at,finished_at)
    VALUES (?,?,'ok','{}',?,?) RETURNING id`, uid, kind, started, started).one().id
  return { id }
}
function finishRun(ctx: RpcContext, run: Run, status: 'ok' | 'error', summary: unknown): void {
  ctx.sql.exec('UPDATE mk_maintenance_runs SET status=?,summary_json=?,finished_at=? WHERE id=?', status, JSON.stringify(summary), new Date().toISOString(), run.id)
}
/** Runs the alarm within `delay`. An earlier alarm stays: a save or a settings change during a run asked for it. */
async function schedule(ctx: RpcContext, delay = 1000): Promise<void> {
  const due = Date.now() + delay
  const current = await ctx.storage.getAlarm()
  if (current === null || current > due) await ctx.storage.setAlarm(due)
}
const semanticOn = (ctx: RpcContext) => getSetting(ctx.sql, 'memokit.semanticSearch')

/**
 * Emptying the index while `memokit.semanticSearch` is off. The sweep removes every id this database ever gave out
 * (AUTOINCREMENT never reuses one), not only those in `mk_vectors`: an edit drops its row there before the vector is
 * replaced, and an interrupted sync stores vectors without a row. Progress is in the object's key-value storage, which
 * backups leave out: a restored database starts over. The first sync after turning on deletes it.
 */
const SWEEP = 'memokit:index-sweep'
type Sweep = { memory: number; chunk: number; done: boolean }
const sweepState = (ctx: RpcContext) => ctx.storage.kv.get<Sweep>(SWEEP)

/** Inside the write lock: the next ids to remove, or null when the index is empty or the setting is on again. */
function nextSweep(ctx: RpcContext): { ids: string[]; dropped: number; next: Sweep } | null {
  if (semanticOn(ctx)) return null
  const at = sweepState(ctx) ?? { memory: 1, chunk: 1, done: false }
  if (!at.done) {
    const last = new Map(rows<{ name: string; seq: number }>(ctx, "SELECT name,seq FROM sqlite_sequence WHERE name IN ('mk_memories','mk_doc_chunks')").map(row => [row.name, row.seq]))
    const next = { ...at }
    const ids: string[] = []
    while (ids.length < SWEEP_SIZE && next.memory <= (last.get('mk_memories') ?? 0)) ids.push(`m:${next.memory++}`)
    while (ids.length < SWEEP_SIZE && next.chunk <= (last.get('mk_doc_chunks') ?? 0)) ids.push(`c:${next.chunk++}`)
    if (ids.length) {
      // Forget the rows before the vectors go: if this stops halfway and the setting is turned on, they are indexed again.
      const dropped = rows(ctx, 'DELETE FROM mk_vectors WHERE vector_id IN (SELECT value FROM json_each(?)) RETURNING vector_id', JSON.stringify(ids)).length
      return { ids, dropped, next }
    }
    ctx.storage.kv.put(SWEEP, { ...at, done: true } satisfies Sweep)
  }
  // Nothing is indexed while the setting is off, so a record deleted since has no vector.
  ctx.sql.exec('DELETE FROM mk_vector_deletes')
  return null
}

/** One bounded round of emptying. `remaining` asks for another. */
async function emptyIndex(ctx: RpcContext): Promise<{ deleted: number; remaining: boolean }> {
  const store = vectorStore(ctx.env)
  if (!store) return { deleted: 0, remaining: false }
  return serialized(ctx.sql, async () => {
    let deleted = 0
    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const sweep = await ctx.write(() => nextSweep(ctx))
      if (!sweep) return { deleted, remaining: false }
      await store.remove(sweep.ids)
      await ctx.write(() => {
        ctx.sql.exec('DELETE FROM mk_vector_deletes WHERE vector_id IN (SELECT value FROM json_each(?))', JSON.stringify(sweep.ids))
        ctx.storage.kv.put(SWEEP, sweep.next)
      })
      deleted += sweep.dropped
    }
    return { deleted, remaining: true }
  })
}
function pendingDeletes(ctx: RpcContext): string[] {
  return rows<{ vector_id: string }>(ctx, 'SELECT vector_id FROM mk_vector_deletes ORDER BY queued_at,vector_id LIMIT ?', BATCH_SIZE).map(row => row.vector_id)
}
function pendingRows(ctx: RpcContext, uid: number): PendingRow[] {
  return rows<PendingRow>(ctx,
    `SELECT 'm:'||m.id vector_id,m.user_id,m.space_id,'memory' entity_type,m.id entity_id,m.content,'' heading
     FROM mk_memories m LEFT JOIN mk_vectors v ON v.vector_id='m:'||m.id WHERE m.user_id=? AND v.vector_id IS NULL
     UNION ALL
     SELECT 'c:'||c.id vector_id,c.user_id,d.space_id,'chunk' entity_type,c.id entity_id,c.content,c.heading
     FROM mk_doc_chunks c JOIN mk_documents d ON d.id=c.doc_id AND d.user_id=c.user_id
     LEFT JOIN mk_vectors v ON v.vector_id='c:'||c.id WHERE c.user_id=? AND v.vector_id IS NULL
     ORDER BY vector_id LIMIT ?`, uid, uid, BATCH_SIZE)
}
async function pendingItems(pending: PendingRow[]): Promise<PendingItem[]> {
  return Promise.all(pending.map(async row => ({
    ...row, id: row.vector_id,
    content_hash: await sha256(row.entity_type === 'chunk' ? `${row.heading}\n${row.content}` : row.content),
    embedding_text: documentText(row.heading, row.content),
  })))
}
function pendingCount(ctx: RpcContext, uid: number): number {
  return ctx.sql.exec<{ n: number }>(`SELECT
    (SELECT count(*) FROM mk_vector_deletes WHERE user_id=?) +
    (SELECT count(*) FROM mk_memories m LEFT JOIN mk_vectors v ON v.vector_id='m:'||m.id WHERE m.user_id=? AND v.vector_id IS NULL) +
    (SELECT count(*) FROM mk_doc_chunks c LEFT JOIN mk_vectors v ON v.vector_id='c:'||c.id WHERE c.user_id=? AND v.vector_id IS NULL) n`, uid, uid, uid).one().n
}

async function syncInternal(ctx: RpcContext, uid: number, store: VectorStore): Promise<{ upserted: number; deleted: number }> {
  return serialized(ctx.sql, async () => {
    const run = await ctx.write(() => startRun(ctx, uid, 'vector_sync'))
    let upserted = 0
    let deleted = 0
    try {
      for (let batch = 0; batch < MAX_BATCHES; batch++) {
        const deletes = await ctx.write(() => pendingDeletes(ctx))
        if (deletes.length) {
          await store.remove(deletes)
          await ctx.write(() => { for (const id of deletes) ctx.sql.exec('DELETE FROM mk_vector_deletes WHERE vector_id=?', id) })
          deleted += deletes.length
          continue
        }
        // Asked again for each batch: once the setting is off, no further text is sent.
        const raw = await ctx.write(() => {
          if (!semanticOn(ctx)) return []
          const pending = pendingRows(ctx, uid)
          // From here the index holds vectors again, so the next time off starts a new sweep.
          if (pending.length && sweepState(ctx)) ctx.storage.kv.delete(SWEEP)
          return pending
        })
        const items = await pendingItems(raw)
        if (!items.length) break
        // Masked in strict mode too: refusing a text stored before a pattern was known would stop the whole sync.
        const embeddings = await store.embed(items.map(item => mask(item.embedding_text)), 'document')
        if (embeddings.length !== items.length || embeddings.some(vector => vector.length !== 256 || vector.some(value => !Number.isFinite(value)))) {
          throw new Error('Workers AI mengembalikan jumlah vektor yang tidak sesuai.')
        }
        await store.upsert(items.map((item, index) => ({ id: item.id, values: embeddings[index]!, user_id: uid, space_id: item.space_id, entity_type: item.entity_type, entity_id: item.entity_id })))
        const stale: string[] = []
        await ctx.write(() => {
          for (const item of items) {
            const current = item.entity_type === 'memory'
              ? ctx.sql.exec<{ content: string; heading: string; space_id: number | null }>("SELECT content,'' heading,space_id FROM mk_memories WHERE id=? AND user_id=?", item.entity_id, uid).toArray()[0]
              : ctx.sql.exec<{ content: string; heading: string; space_id: number | null }>(`SELECT c.content,c.heading,d.space_id FROM mk_doc_chunks c JOIN mk_documents d ON d.id=c.doc_id AND d.user_id=c.user_id WHERE c.id=? AND c.user_id=?`, item.entity_id, uid).toArray()[0]
            const currentContent = current && (item.entity_type === 'chunk' ? `${current.heading}\n${current.content}` : current.content)
            if (!current || currentContent !== (item.entity_type === 'chunk' ? `${item.heading}\n${item.content}` : item.content) || current.space_id !== item.space_id) {
              stale.push(item.id)
              continue
            }
            ctx.sql.exec(`INSERT INTO mk_vectors (vector_id,user_id,space_id,entity_type,entity_id,content_hash,indexed_at)
              VALUES (?,?,?,?,?,?,?) ON CONFLICT(vector_id) DO UPDATE SET user_id=excluded.user_id,space_id=excluded.space_id,
              entity_type=excluded.entity_type,entity_id=excluded.entity_id,content_hash=excluded.content_hash,indexed_at=excluded.indexed_at`, item.id, uid, item.space_id, item.entity_type, item.entity_id, item.content_hash, Date.now())
          }
        })
        if (stale.length) await store.remove(stale)
        upserted += items.length - stale.length
      }
      const pending = await ctx.write(() => {
        const count = semanticOn(ctx) ? pendingCount(ctx, uid) : 0
        finishRun(ctx, run, 'ok', { upserted, deleted, pending: count })
        return count
      })
      await schedule(ctx, pending ? 1000 : DAY)
      return { upserted, deleted }
    } catch (error) {
      await ctx.write(() => finishRun(ctx, run, 'error', { upserted, deleted, error: 'Sinkronisasi vektor gagal.' }))
      await schedule(ctx, 3_600_000)
      throw error
    }
  })
}

/** FTS5 remains available when semantic search is disabled or optional bindings are unavailable. */
export async function recall(ctx: RpcContext, uid: number, input: unknown): Promise<Hits | Failure> {
  const search = parseSearch(input)
  if (isFailure(search)) return search
  const limit = search.limit ?? 20
  const offset = ((search.page ?? 1) - 1) * limit
  const store = vectorStore(ctx.env, ctx.sql)
  if (!store || offset >= 50) return searchFts(ctx, uid, search)
  const safeQuery = protect(search.query!, getSetting(ctx.sql, 'memokit.privacyMode'))
  if (isFailure(safeQuery)) return searchFts(ctx, uid, search)
  let matches: { id: string; score: number }[]
  try {
    const [queryVector] = await store.embed([safeQuery.value], 'query')
    const floor = getSetting(ctx.sql, 'memokit.semanticMinScore')
    const filtered = Boolean(search.memory_type || search.tag || search.pinned !== undefined)
    matches = (await store.query(queryVector, uid, search.space_id, filtered ? FILTERED_TOP_K : TOP_K)).filter(match => match.score >= floor)
  } catch {
    return searchFts(ctx, uid, search)
  }
  const fts = searchFts(ctx, uid, { ...search, limit: 50, page: 1 })
  if (isFailure(fts)) return fts
  const vectorItems = vectorHits(ctx, uid, search, matches.map(match => match.id))
  const byId = new Map(vectorItems.map(hit => [`${hit.entity_type === 'memory' ? 'm' : 'c'}:${hit.id}`, hit]))
  const ranked = matches.flatMap(match => byId.has(match.id) ? [byId.get(match.id)!] : [])
  const fused = fuseRanked(fts.items, ranked, 100)
  const similarity = new Map(matches.map(match => [match.id, Math.round(match.score * 1000) / 1000]))
  const scored = fused.map(hit => {
    const score = similarity.get(`${hit.entity_type === 'memory' ? 'm' : 'c'}:${hit.id}`)
    return score === undefined ? hit : { ...hit, similarity: score }
  })
  // Array.prototype.sort is stable, so equal scores and all keyword-only hits keep their hybrid order.
  if (search.order === 'similarity') scored.sort((a, b) => (b.similarity ?? -1) - (a.similarity ?? -1))
  const items = scored.slice(offset, offset + limit)
  return { items, total: Math.max(fts.total, fused.length), mode: 'hybrid' }
}

/**
 * RRF scores of neighbouring ranks differ by roughly 1.6% near the top, and by about 15% between ranks 1 and 10.
 * The boosts below only break ties: even a pinned, important decision gains about 3.5%, which moves it up two
 * or three places and never past a clearly more relevant hit. A typical memory (importance 0.5, fact, fresh) scores exactly 1.
 */
const salience: Record<Memory['memory_type'], number> = { decision: 1.005, procedure: 1.005, fact: 1, preference: 0.9975, note: 0.995 }
function hitBoost(hit: Hit): number {
  if (hit.entity_type !== 'memory') return 1
  const daysOld = Math.max(0, (Date.now() - Date.parse(hit.updated_at)) / DAY)
  const recency = 0.99 + 0.01 * Math.exp(-daysOld / 180)
  const access = 1 + Math.min(hit.access_count, 20) * 0.0005
  return (hit.pinned ? 1.02 : 1) * (0.99 + hit.importance * 0.02) * salience[hit.memory_type] * recency * access * (0.995 + hit.decay_score * 0.01)
}
function fuseRanked(fts: Hit[], vector: Hit[], limit: number): Hit[] {
  const scores = new Map<string, number>()
  const hits = new Map<string, Hit>()
  const key = (hit: Hit) => `${hit.entity_type === 'memory' ? 'm' : 'c'}:${hit.id}`
  fts.forEach((hit, rank) => { const id = key(hit); hits.set(id, hit); scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + rank + 1)) })
  vector.forEach((hit, rank) => { const id = key(hit); hits.set(id, hit); scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + rank + 1)) })
  return [...hits.entries()].map(([id, hit]) => ({ id, hit, score: (scores.get(id) ?? 0) * hitBoost(hit) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit).map(entry => entry.hit)
}

/** Incrementally drains deletes before upserts, with bounded external calls per invocation; empties the index while the setting is off. */
export async function syncVectors(ctx: RpcContext, uid: number): Promise<{ upserted: number; deleted: number } | Failure> {
  const enabled = await ctx.write(() => semanticOn(ctx))
  if (!Number.isSafeInteger(uid) || uid < 1) return fail('Pengguna tidak valid.')
  if (!enabled) {
    try {
      const { deleted, remaining } = await emptyIndex(ctx)
      if (remaining) await schedule(ctx)
      return { upserted: 0, deleted }
    } catch {
      await schedule(ctx, 3_600_000)
      return fail('Indeks pencarian belum bisa dikosongkan. Akan dicoba lagi dalam satu jam.', 503)
    }
  }
  const store = vectorStore(ctx.env)
  if (!store) {
    const run = await ctx.write(() => startRun(ctx, uid, 'vector_sync'))
    await ctx.write(() => finishRun(ctx, run, 'error', { error: 'Layanan pencarian semantik (Workers AI / Vectorize) belum aktif di lingkungan ini.' }))
    await schedule(ctx, DAY)
    return fail('Layanan pencarian semantik (Workers AI / Vectorize) belum aktif di lingkungan ini.', 503)
  }
  try {
    return await syncInternal(ctx, uid, store)
  } catch {
    return fail('Sinkronisasi vektor gagal. Pekerjaan tertunda akan dicoba lagi.', 503)
  }
}

const tokens = (text: string) => new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
function nearDuplicateCandidates(ctx: RpcContext, uid: number) {
  const memories = rows<{ id: number; content: string }>(ctx, 'SELECT id,content FROM mk_memories WHERE user_id=? AND valid_to IS NULL ORDER BY updated_at DESC LIMIT 128', uid)
  const words = memories.map(memory => tokens(memory.content))
  const candidates: { first_id: number; second_id: number; similarity: number }[] = []
  for (let i = 0; i < memories.length; i++) for (let j = i + 1; j < memories.length; j++) {
    const a = words[i]!, b = words[j]!
    if (!a.size || !b.size) continue
    let intersection = 0
    for (const word of a) if (b.has(word)) intersection++
    const similarity = intersection / (a.size + b.size - intersection)
    if (similarity >= 0.75) candidates.push({ first_id: Math.min(memories[i]!.id, memories[j]!.id), second_id: Math.max(memories[i]!.id, memories[j]!.id), similarity: Number(similarity.toFixed(3)) })
  }
  return candidates.sort((a, b) => b.similarity - a.similarity).slice(0, 50)
}

/** Recalculates decay, rebuilds backlinks, and reports candidates without deleting memories. */
export async function dreamCycle(ctx: RpcContext, uid: number): Promise<{ orphans: Memory[]; near_duplicates: { first_id: number; second_id: number; similarity: number }[]; vectors: { upserted: number; deleted: number } | Failure } | Failure> {
  const run = await ctx.write(() => Number.isSafeInteger(uid) && uid > 0 ? startRun(ctx, uid, 'dream_cycle') : null)
  if (!run) return fail('Pengguna tidak valid.')
  try {
    const maintenance = await ctx.write(() => {
      const stamp = new Date().toISOString()
      ctx.sql.exec(`UPDATE mk_memories SET decay_score = min(1.0, importance * max(0, 1 - max(0, julianday(?) - julianday(created_at)) / 365.0) * (1 + min(access_count,20) * 0.01)) WHERE user_id=? AND pinned=0`, stamp, uid)
      rebuildLinks(ctx.sql, uid)
      return { orphans: orphans(ctx.sql, uid), near_duplicates: nearDuplicateCandidates(ctx, uid) }
    })
    // While the setting is off, the alarm empties the index; there is nothing to do per user.
    const vectors = vectorStore(ctx.env, ctx.sql) ? await syncVectors(ctx, uid) : { upserted: 0, deleted: 0 }
    await ctx.write(() => finishRun(ctx, run, 'ok', { orphan_candidates: maintenance.orphans.length, near_duplicates: maintenance.near_duplicates, vectors }))
    return { ...maintenance, vectors }
  } catch {
    await ctx.write(() => finishRun(ctx, run, 'error', { error: 'Siklus perawatan gagal dijalankan.' }))
    await schedule(ctx, 3_600_000)
    return fail('Siklus perawatan gagal dijalankan.', 503)
  }
}

export function vectorStatus(ctx: RpcContext, uid: number) {
  const enabled = Boolean(vectorStore(ctx.env, ctx.sql))
  const on = semanticOn(ctx)
  const pending = on ? pendingCount(ctx, uid) : 0
  const index = on ? 'on' : !vectorStore(ctx.env) ? 'off' : sweepState(ctx)?.done ? 'empty' : 'emptying'
  const indexed = ctx.sql.exec<{ n: number }>('SELECT count(*) n FROM mk_vectors WHERE user_id=?', uid).one().n
  const lastRun = ctx.sql.exec<{ kind: string; status: string; summary_json: string; finished_at: string }>(
    'SELECT kind,status,summary_json,finished_at FROM mk_maintenance_runs WHERE user_id=? ORDER BY finished_at DESC,kind ASC LIMIT 1', uid).toArray()[0] ?? null
  const lastDream = ctx.sql.exec<{ summary_json: string }>("SELECT summary_json FROM mk_maintenance_runs WHERE user_id=? AND kind='dream_cycle' AND status='ok' ORDER BY id DESC LIMIT 1", uid).toArray()[0]
  const near_duplicates = lastDream ? JSON.parse(lastDream.summary_json).near_duplicates ?? [] : []
  return { enabled, index, pending, indexed, lastRun, orphans: orphans(ctx.sql, uid), near_duplicates }
}

/** The Durable Object alarm drains queued work and runs the dream cycle daily. While the setting is off, it empties the index first. */
export async function alarm(ctx: RpcContext): Promise<void> {
  let retry = false, remaining = false
  if (!semanticOn(ctx)) {
    try {
      if ((await emptyIndex(ctx)).remaining) return await schedule(ctx)
    } catch {
      retry = true
    }
  }
  const state = await ctx.write(() => ({
    users: rows<{ user_id: number; last: string | null }>(ctx, `SELECT owner.user_id,
      (SELECT max(finished_at) FROM mk_maintenance_runs WHERE user_id=owner.user_id AND kind='dream_cycle') last
      FROM (SELECT user_id FROM mk_memories UNION SELECT user_id FROM mk_doc_chunks) owner ORDER BY last,owner.user_id`),
    hasDeletes: pendingDeletes(ctx).length > 0,
    enabled: Boolean(vectorStore(ctx.env, ctx.sql)),
  }))
  for (const { user_id: uid, last } of state.users) {
    if (!last || Date.parse(last) + DAY <= Date.now()) {
      const cycle = await dreamCycle(ctx, uid)
      retry ||= isFailure(cycle) || isFailure(cycle.vectors)
    } else if (state.enabled && pendingCount(ctx, uid)) {
      const sync = await syncVectors(ctx, uid)
      retry ||= isFailure(sync)
    }
    if (state.enabled && pendingCount(ctx, uid)) remaining = true
  }
  // A deleted account may have no remaining rows to drive a per-user sync.
  const store = vectorStore(ctx.env, ctx.sql)
  if (state.hasDeletes && store && !retry) {
    const ids = pendingDeletes(ctx)
    try {
      if (ids.length) {
        await store.remove(ids)
        await ctx.write(() => { for (const id of ids) ctx.sql.exec('DELETE FROM mk_vector_deletes WHERE vector_id=?', id) })
        remaining ||= pendingDeletes(ctx).length > 0
      }
    } catch {
      retry = true
    }
  }
  if (remaining || state.users.length || retry) {
    const due = state.users.reduce((delay, user) => {
      const next = user.last ? Date.parse(user.last) + DAY - Date.now() : DAY
      return next > 0 ? Math.min(delay, next) : delay
    }, DAY)
    await schedule(ctx, retry ? 3_600_000 : remaining ? 1000 : due)
  }
}

/** Called inside the DO write lock, after relevant record writes; coalesces work into one alarm. */
const scheduledWrites = ['memokitCreateMemory', 'memokitUpdateMemory', 'memokitForgetMemory', 'memokitSaveDoc', 'memokitDeleteDoc', 'memokitDeleteSpace', 'memokitImportData', 'saveSettings', 'deleteUser', 'authDeleteAccount']
export function afterWrite(ctx: RpcContext, method: string, _result: unknown): void {
  if (scheduledWrites.includes(method) && !isFailure(_result)) void ctx.storage.setAlarm(Date.now() + 1000)
}

// Background work through `kp_jobs` (docs/keepit/SPEC.md, "Background work"). A write adds a job in the same block as its
// change; `scheduleAlarm` points the Durable Object's alarm at the earliest one; `runAlarm` does what is due. The network
// is called between locked steps, never inside one. Runs inside the Durable Object.
//
// - `crawl`, ref: bookmark id. Reads a link's page (crawl.ts).
// - `render`, ref: bookmark id. Opens it in a browser when `crawl` could not read it (render.ts).
// - `import`, ref: 'next'. Starts the `crawl` of one imported link, then waits for the next one's turn.
// - `ai`, ref: bookmark id. Has the model tag and summarize it (ai.ts).
// - `ai_backlog`, ref: 'next'. Starts the `ai` of one older bookmark, then waits for the next one's turn.
// - `embed`, ref: 'next'. Stores the vectors that are missing (vectors.ts).
// - `delete_vector`, ref: bookmark id. Queued by the trigger on `kp_bookmarks`.
// - `delete_object`, ref: R2 key. Queued by the trigger on `kp_assets`.
// - `orphan`, ref: asset id. Deletes an upload that no bookmark took within a day.
import type { RpcContext } from '@/server/plugin'
import { aiDue, backlogDue } from './ai'
import { IMPORT_GAP_MS } from './contract'
import { crawl, giveUp, render, WAITING } from './crawl'
import { countRender, mayRender } from './render'
import { embedDue, queueEmbed } from './vectors'

type Kind = 'ai' | 'ai_backlog' | 'crawl' | 'render' | 'import' | 'embed' | 'delete_object' | 'delete_vector' | 'orphan'

/** Adds a job, or starts it over. */
export function queueJob(sql: SqlStorage, kind: Kind, ref: string, runAt: number) {
  sql.exec('INSERT INTO kp_jobs (kind, ref, run_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET run_at = excluded.run_at, attempts = 0', kind, ref, runAt)
}

// The time last set, per storage: saves a storage call on every write that moved nothing.
const alarms = new WeakMap<DurableObjectStorage, number | null>()

/** Points the alarm at the earliest job, or clears it. */
export function scheduleAlarm(storage: DurableObjectStorage) {
  const next = storage.sql.exec<{ at: number | null }>('SELECT min(run_at) AS at FROM kp_jobs').one().at
  if (alarms.has(storage) && alarms.get(storage) === next) return
  alarms.set(storage, next)
  if (next === null) void storage.deleteAlarm()
  else void storage.setAlarm(Math.max(next, Date.now()))
}

/** Pages read at once: with redirects and the image, three stay under the free plan's 50 subrequests per invocation. */
const CRAWLS = 3
/** How often a page is tried, and the wait after each try. Short: the app keeps asking while a link is pending. */
const CRAWL_TRIES = 3
const CRAWL_RETRY_MS = [10_000, 60_000]
/** A started crawl comes back after this if the object died meanwhile. Longer than a crawl can take. */
const LEASE_MS = 90_000
const MINUTE = 60_000

type Job = { ref: string; attempts: number }
const due = (sql: SqlStorage, kind: Kind, limit: number) =>
  sql.exec<Job>('SELECT ref, attempts FROM kp_jobs WHERE kind = ? AND run_at <= ? ORDER BY run_at, ref LIMIT ?', kind, Date.now(), limit).toArray()
const done = (sql: SqlStorage, kind: Kind, refs: string[]) =>
  sql.exec('DELETE FROM kp_jobs WHERE kind = ? AND ref IN (SELECT value FROM json_each(?))', kind, JSON.stringify(refs))

/** Deletes what is kept outside the database for rows that are gone. */
async function deleteOutside(ctx: RpcContext, kind: 'delete_object' | 'delete_vector', limit: number, remove: (refs: string[]) => Promise<unknown>) {
  const jobs = due(ctx.sql, kind, limit)
  if (!jobs.length) return
  const keys = jobs.map(job => job.ref)
  try {
    await remove(keys)
  } catch (error) {
    console.error(`${kind} failed`, error)
    // Never given up: what nobody can reach any more must go.
    await ctx.write(() => ctx.sql.exec(`UPDATE kp_jobs SET run_at = ? + min(1 << min(attempts, 10), 1440) * ${MINUTE}, attempts = attempts + 1
      WHERE kind = ? AND ref IN (SELECT value FROM json_each(?))`, Date.now(), kind, JSON.stringify(keys)))
    return
  }
  await ctx.write(() => done(ctx.sql, kind, keys))
}

/** Always takes the lock, also with nothing to drop: as the first step it makes the whole alarm wait for a running backup. */
async function dropOrphans(ctx: RpcContext) {
  await ctx.write(() => {
    const ids = due(ctx.sql, 'orphan', 500).map(job => job.ref)
    if (!ids.length) return
    ctx.sql.exec('DELETE FROM kp_assets WHERE bookmark_id IS NULL AND id IN (SELECT value FROM json_each(?))', JSON.stringify(ids))
    done(ctx.sql, 'orphan', ids)
  })
}

/** Has imported links read, if there are any and nothing does so yet. */
export function startImported(sql: SqlStorage) {
  sql.exec("INSERT INTO kp_jobs (kind, ref, run_at) VALUES ('import', 'next', ?) ON CONFLICT DO NOTHING", Date.now())
}

async function importedDue(ctx: RpcContext) {
  if (!due(ctx.sql, 'import', 1).length) return
  await ctx.write(() => {
    const next = ctx.sql.exec<{ id: string }>(`SELECT bookmark_id AS id FROM kp_links WHERE ${WAITING}
      AND NOT EXISTS (SELECT 1 FROM kp_jobs WHERE kind = 'crawl' AND ref = bookmark_id) LIMIT 1`).toArray()[0]
    if (next) queueJob(ctx.sql, 'crawl', next.id, Date.now())
    if (next) queueJob(ctx.sql, 'import', 'next', Date.now() + IMPORT_GAP_MS)
    else done(ctx.sql, 'import', ['next'])
  })
}

/** One page at a time. */
async function renderDue(ctx: RpcContext) {
  if (!due(ctx.sql, 'render', 1).length) return
  const job = await ctx.write(() => {
    const [next] = due(ctx.sql, 'render', 1)
    if (!next) return null
    // Started before, and it took the object with it; or turned off or used up since.
    if (next.attempts > 0 || !mayRender(ctx.sql)) {
      giveUp(ctx.sql, next.ref)
      return null
    }
    countRender(ctx.sql)
    ctx.sql.exec("UPDATE kp_jobs SET attempts = 1, run_at = ? WHERE kind = 'render' AND ref = ?", Date.now() + LEASE_MS, next.ref)
    return next
  })
  if (job) await render(ctx, job.ref).catch(error => console.error('Reading a page in the browser failed', error))
}

async function crawlDue(ctx: RpcContext) {
  if (!due(ctx.sql, 'crawl', 1).length) return
  // Counted before the page is read, so one that kills the object is not tried forever.
  const jobs = await ctx.write(() => due(ctx.sql, 'crawl', CRAWLS).filter(({ ref, attempts }) => {
    if (attempts < CRAWL_TRIES) {
      ctx.sql.exec("UPDATE kp_jobs SET attempts = attempts + 1, run_at = ? WHERE kind = 'crawl' AND ref = ?", Date.now() + LEASE_MS, ref)
      return true
    }
    giveUp(ctx.sql, ref)
    return false
  }))
  const results = await Promise.allSettled(jobs.map(({ ref, attempts }) => crawl(ctx, ref, CRAWL_RETRY_MS[attempts] ?? null)))
  for (const result of results) if (result.status === 'rejected') console.error('Reading a page failed', result.reason)
}

/** The Durable Object's alarm. What is left, or came meanwhile, gets the next one. */
export async function runAlarm(ctx: RpcContext) {
  alarms.delete(ctx.storage)
  try {
    await dropOrphans(ctx)
    await importedDue(ctx)
    await backlogDue(ctx)
    await Promise.all([
      // R2 deletes at most 1000 keys at once.
      deleteOutside(ctx, 'delete_object', 1000, keys => ctx.env.FILES.delete(keys)),
      deleteOutside(ctx, 'delete_vector', 100, ids => ctx.env.VECTORS.deleteByIds(ids)),
      crawlDue(ctx), renderDue(ctx), aiDue(ctx), embedDue(ctx),
    ])
    await ctx.write(() => queueEmbed(ctx.sql))
  } finally {
    scheduleAlarm(ctx.storage)
  }
}

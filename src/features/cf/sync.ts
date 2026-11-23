// The snapshot sync (docs/cf-manager/SPEC.md "Snapshot and sync"). Queued accounts are synced in small steps: first a
// scan of the account (zones and permissions), then each product plugin's steps (one per zone, say). An alarm run
// makes at most SYNC_BUDGET Cloudflare calls, because a Worker invocation may make only so many (50 on the Free plan);
// progress is kept per account, so the next run goes on where this one stopped. Network calls happen outside the lock;
// each step's results are written in one transaction.
import type { RpcContext } from '@/server/plugin'
import { getSetting } from '@/features/settings/server'
import { CfError } from './api'
import type { Perm } from './contract'
import { openToken } from './crypto'
import { scanAccount, type ZoneRow } from './discover'
import {
  accountZones, finishAccount, insertToken, purgeActivity, queueAccounts, queuedCount, refuseToken, replaceToken, startAccount, stepDone, takeQueued,
  type AddResult, type Queued, type ReplaceResult,
} from './server'
import type { Checked } from './tokens'

/** One unit of a sync. `cost` estimates its Cloudflare calls; `run` fetches and returns the write of its results. */
export type SyncStep = { key: string; cost: number; run: (token: string) => Promise<(sql: SqlStorage) => void> }

/** A product plugin's part of a sync, registered from its plugin.ts. `steps` reads the snapshot only. */
export type ProductSync = {
  plugin: string
  /** The permission without which the product is skipped (the sync is then "partial"). */
  perm: Perm
  label: string
  steps: (sql: SqlStorage, account: { account_id: string; perms: Perm[]; zones: ZoneRow[] }) => SyncStep[]
}

/** Cloudflare calls one alarm run may make, below the Free plan's 50 subrequests per invocation. */
export const SYNC_BUDGET = 40

const products: ProductSync[] = []

/** Called from a product plugin's plugin.ts, at load. A disabled plugin's steps are skipped at run time. */
export function registerProductSync(product: ProductSync) {
  if (!products.some((p) => p.plugin === product.plugin)) products.push(product)
}

async function enabledProducts(): Promise<ProductSync[]> {
  // Read at run time: @/server/plugins imports every plugin.ts, which imports this file.
  const { plugins } = await import('@/server/plugins')
  return products.filter((p) => plugins.active.some((plugin) => plugin.name === p.plugin))
}

const HOUR = 3_600_000
const RETRY = 1_000
const RATE_LIMITED = 30_000

const interval = (sql: SqlStorage) => Number(getSetting(sql, 'cf.syncHours')) * HOUR

/**
 * At each start: runs the alarm now when accounts wait (a product plugin's migration queues every account, so a deploy
 * that adds a product fills its snapshot at once), else books the periodic run when none is set. Scheduling does not
 * write tables, so `init` may call it.
 */
export function bookAlarm(ctx: RpcContext) {
  const every = interval(ctx.sql), waiting = queuedCount(ctx.sql) > 0
  void ctx.state.storage.getAlarm().then((at) => {
    if (waiting && (at === null || at > Date.now() + RETRY)) return ctx.state.storage.setAlarm(Date.now())
    if (at === null && every > 0) return ctx.state.storage.setAlarm(Date.now() + every)
  })
}

/** SQL for a product plugin's first migration: queue every account, so the new product's snapshot fills after deploy. */
export const QUEUE_ALL = `UPDATE cf_accounts SET queued = 1, sync_progress = NULL;`

/** Stores a checked token (tokens.ts) and wakes the alarm for its first sync. Runs inside a write. */
export async function storeToken(ctx: RpcContext, label: string, checked: Checked, legacy: boolean): Promise<AddResult> {
  const result = insertToken(ctx.sql, label, checked.last4, checked.sealed, checked.scans, legacy)
  if (result.ok) await ctx.state.storage.setAlarm(Date.now())
  return result
}

/** Swaps a token's value for a checked one. Runs inside a write. */
export async function swapToken(ctx: RpcContext, id: number, checked: Checked): Promise<ReplaceResult> {
  const result = replaceToken(ctx.sql, id, checked.last4, checked.sealed, checked.scans)
  if (result.ok) await ctx.state.storage.setAlarm(Date.now())
  return result
}

/** Queues one account or all and wakes the alarm now. Runs inside a write. */
export async function requestSync(ctx: RpcContext, accountId: string | null): Promise<number> {
  const n = queueAccounts(ctx.sql, accountId)
  if (n) await ctx.state.storage.setAlarm(Date.now())
  return n
}

type Job = { account: Queued; step: SyncStep; scan: boolean }

/** The steps an account still needs: its scan, or the products' steps not done yet. Empty when it is finished. */
function pending(sql: SqlStorage, account: Queued, active: ProductSync[]): Job[] {
  if (!account.progress) {
    const cost = 1 + Math.ceil(account.zones / 50) + 5
    return [{ account, scan: true, step: { key: 'scan', cost, run: async (token) => {
      const scan = await scanAccount(token, account.account_id, account.name, account.perms.includes('account'))
      const skipped = active.filter((p) => !scan.perms.includes(p.perm)).map((p) => `${p.label}: token kurang izin`)
      return (db) => startAccount(db, scan, skipped)
    } } }]
  }
  const done = new Set(account.progress.done)
  const zones = accountZones(sql, account.account_id)
  return active.filter((p) => account.perms.includes(p.perm))
    .flatMap((p) => p.steps(sql, { account_id: account.account_id, perms: account.perms, zones }))
    .filter((step) => !done.has(step.key))
    .map((step) => ({ account, step, scan: false }))
}

/**
 * The alarm: purges old activity, queues every account on a periodic run that finds the queue empty, then runs steps
 * in batches (at most `cf.syncParallel` at once) until the budget is spent or nothing is left, and books the next run:
 * soon while accounts wait, else after the interval. Errors are logged, not rethrown (the runtime would retry at once).
 */
export async function alarm(ctx: RpcContext) {
  let next: number | null = null
  try {
    await ctx.write(() => purgeActivity(ctx.sql))
    const every = interval(ctx.sql)
    if (!queuedCount(ctx.sql)) {
      if (every <= 0) return
      await ctx.write(() => queueAccounts(ctx.sql, null))
    }
    const parallel = Number(getSetting(ctx.sql, 'cf.syncParallel'))
    const active = await enabledProducts()
    const tokens = new Map<number, Promise<string>>()
    const tokenOf = (a: Queued) => {
      let token = tokens.get(a.token_id)
      if (!token) { token = openToken(ctx.env, a); tokens.set(a.token_id, token) }
      return token
    }
    let used = 0, limited = false
    while (!limited) {
      const batch: Job[] = []
      let room = SYNC_BUDGET - used
      for (const account of takeQueued(ctx.sql)) {
        const jobs = pending(ctx.sql, account, active)
        if (!jobs.length) { await ctx.write(() => finishAccount(ctx.sql, account.account_id)); continue }
        for (const job of jobs) {
          if (batch.length >= parallel) break
          // A step larger than the whole budget still runs, alone, at the start of a run.
          if (job.step.cost > room && !(used === 0 && !batch.length)) { room = 0; break }
          batch.push(job)
          room -= job.step.cost
        }
        if (batch.length >= parallel || room <= 0) break
      }
      if (!batch.length) break
      used += batch.reduce((sum, job) => sum + job.step.cost, 0)
      const outcomes = await Promise.all(batch.map((job) => runJob(ctx, job, tokenOf)))
      limited = outcomes.includes('limited')
      if (used >= SYNC_BUDGET) break
    }
    next = queuedCount(ctx.sql) ? Date.now() + (limited ? RATE_LIMITED : RETRY) : every > 0 ? Date.now() + every : null
  } catch (error) {
    console.error('cf: alarm failed', error)
    next = Date.now() + RATE_LIMITED
  } finally {
    if (next !== null) await ctx.state.storage.setAlarm(next)
  }
}

async function runJob(ctx: RpcContext, { account, step, scan }: Job, tokenOf: (a: Queued) => Promise<string>): Promise<'ok' | 'limited'> {
  const id = account.account_id
  try {
    const write = await step.run(await tokenOf(account))
    await ctx.write(() => (scan ? write(ctx.sql) : stepDone(ctx.sql, id, step.key, write, null)))
    return 'ok'
  } catch (error) {
    if (error instanceof CfError && error.status === 429) return 'limited' // stays queued with its progress
    if (!(error instanceof CfError)) console.error('cf: sync step failed', id, step.key, error)
    const message = error instanceof CfError ? error.message : 'Sinkronisasi gagal.'
    if (error instanceof CfError && error.status === 401) await ctx.write(() => refuseToken(ctx.sql, account.token_id, message))
    else if (scan) await ctx.write(() => finishAccount(ctx.sql, id, message))
    else await ctx.write(() => stepDone(ctx.sql, id, step.key, null, `${step.key}: ${message}`))
    return 'ok'
  }
}

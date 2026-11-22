// The snapshot sync (docs/cf-manager/SPEC.md "Snapshot and sync"): a queue of accounts drained a few at a time by the
// Durable Object's alarm. Network calls happen outside the lock; each account's results are written in one step.
import type { RpcContext } from '@/server/plugin'
import { getSetting } from '@/features/settings/server'
import { CfError } from './api'
import type { Perm } from './contract'
import { openToken } from './crypto'
import { scanAccount, type Scan, type ZoneRow } from './discover'
import { finishAccount, insertToken, purgeActivity, queueAccounts, queuedCount, refuseToken, replaceToken, takeQueued, type AddResult, type Queued, type ReplaceResult } from './server'
import type { Checked } from './tokens'

/**
 * A product plugin's part of a sync. `fetch` reads Cloudflare for one account and returns a function that replaces
 * the product's snapshot of that account; it runs inside the same transaction as the account's own results.
 */
export type ProductSync = {
  plugin: string
  perm: Perm
  fetch: (token: string, account: { account_id: string; zones: ZoneRow[] }) => Promise<(sql: SqlStorage) => void>
}

const products: ProductSync[] = []

/** Called from a product plugin's plugin.ts, at load. A disabled plugin's step is skipped at run time. */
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

/** Books the periodic run when no alarm is set. Scheduling does not write tables, so `init` may call it. */
export function bookAlarm(ctx: RpcContext) {
  const every = interval(ctx.sql)
  if (every > 0) void ctx.state.storage.getAlarm().then((at) => (at === null ? ctx.state.storage.setAlarm(Date.now() + every) : undefined))
}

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

type Outcome = { rateLimited: boolean }

async function syncAccount(ctx: RpcContext, account: Queued, active: ProductSync[]): Promise<Outcome> {
  let scan: Scan | null = null
  try {
    const token = await openToken(ctx.env, account)
    scan = await scanAccount(token, account.account_id, account.name, account.perms.includes('account'))
    const writers: ((sql: SqlStorage) => void)[] = []
    const problems: string[] = []
    for (const product of active) {
      if (!scan.perms.includes(product.perm)) { problems.push(`${product.plugin}: token kurang izin`); continue }
      try {
        writers.push(await product.fetch(token, { account_id: account.account_id, zones: scan.zones }))
      } catch (error) {
        if (error instanceof CfError && error.status === 429) throw error
        problems.push(`${product.plugin}: ${error instanceof CfError ? error.message : 'gagal'}`)
      }
    }
    const done = scan
    await ctx.write(() => finishAccount(ctx.sql, account.account_id, done, problems.length ? 'partial' : 'ok', problems.join('; ') || null, writers))
    return { rateLimited: false }
  } catch (error) {
    const message = error instanceof CfError ? error.message : 'Sinkronisasi gagal.'
    if (!(error instanceof CfError)) console.error('cf: sync failed', account.account_id, error)
    if (error instanceof CfError && error.status === 401) await ctx.write(() => refuseToken(ctx.sql, account.token_id, message))
    else await ctx.write(() => finishAccount(ctx.sql, account.account_id, null, 'error', message, [], error instanceof CfError && error.status === 429))
    return { rateLimited: error instanceof CfError && error.status === 429 }
  }
}

/**
 * The alarm: purges old activity, takes a few queued accounts (all of them on a periodic run that finds the queue
 * empty), syncs them in parallel, and books the next run: soon while accounts wait, else after the interval.
 * Errors are logged, not rethrown (the runtime would retry at once).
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
    const batch = takeQueued(ctx.sql, Number(getSetting(ctx.sql, 'cf.syncParallel')))
    const active = await enabledProducts()
    const outcomes = await Promise.all(batch.map((account) => syncAccount(ctx, account, active)))
    next = queuedCount(ctx.sql)
      ? Date.now() + (outcomes.some((o) => o.rateLimited) ? RATE_LIMITED : RETRY)
      : every > 0 ? Date.now() + every : null
  } catch (error) {
    console.error('cf: alarm failed', error)
    next = Date.now() + RATE_LIMITED
  } finally {
    if (next !== null) await ctx.state.storage.setAlarm(next)
  }
}

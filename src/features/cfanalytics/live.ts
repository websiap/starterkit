// Live refresh of one account's analytics from Cloudflare, updating the snapshot in one write step.
import type { RpcContext } from '@/server/plugin'
import { CfError } from '@/features/cf/api'
import type { Perm } from '@/features/cf/contract'
import { openToken } from '@/features/cf/crypto'
import { sealedFor } from '@/features/cf/server'
import type { RefreshAnalyticsResult } from './contract'
import { accountOf, replaceUsage } from './server'
import { fetchAccountUsage } from './usage'

export type Failure = { ok: false; status: 403 | 404 | 429 | 502; error: string }

async function prepare(ctx: RpcContext, accountId: string): Promise<{ ok: true; token: string } | Failure> {
  const account = accountOf(ctx.sql, accountId)
  const sealed = account ? sealedFor(ctx.sql, accountId) : null
  if (!account || !sealed) return { ok: false, status: 404, error: 'Akun tidak ditemukan.' }
  if (sealed.status !== 'ok') return { ok: false, status: 403, error: 'Cloudflare menolak token akun ini. Ganti tokennya di halaman Akun & token.' }
  const perms = JSON.parse(account.perms) as Perm[]
  if (!perms.includes('analytics')) return { ok: false, status: 403, error: 'Token akun ini belum punya izin Account Analytics: Read.' }
  return { ok: true, token: await openToken(ctx.env, sealed) }
}

/**
 * Fetches fresh usage for one account from Cloudflare and updates its snapshot. Takes the write lock before the
 * network call (so even early refusals wait on backups) and again when saving the snapshot.
 */
export async function refreshUsage(ctx: RpcContext, accountId: string): Promise<({ ok: true } & RefreshAnalyticsResult) | Failure> {
  const ready = await ctx.write(() => prepare(ctx, accountId))
  if (!ready.ok) return ready
  try {
    const report = await fetchAccountUsage(ready.token, accountId)
    const saved = await ctx.write(() => replaceUsage(ctx.sql, accountId, report))
    if (!saved) return { ok: false, status: 404, error: 'Akun tidak ditemukan.' }
    return { ok: true, account_id: accountId, fetched_at: saved.fetched_at, max_share: saved.max_share, report }
  } catch (error) {
    if (error instanceof CfError) {
      const status = error.status === 429 ? 429 : error.denied ? 403 : 502
      return { ok: false, status, error: error.message }
    }
    throw error
  }
}

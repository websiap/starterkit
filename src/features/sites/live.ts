import type { RpcContext } from '@/server/plugin'
import { SITE_MESSAGES, type ActivityAction, type Actor } from './contract'
import { signingKey } from './keys'
import { callSite, type CallResult } from './remote'
import { keyRow, logActivity, type KeyRow } from './store'

// Calls the person waits for (maintenance mode, the cleanup, a site's WordPress users): one signed command to the connector, not
// a job. WP Admin's login (server.ts) is the first of them. Runs inside the Db Durable Object, in a `steps` method.

/**
 * Sends one signed command to a connected site. The site is read under the backup lock (`ctx.write`, the first thing a `steps`
 * method does: it never looks at its arguments before), the call goes out without the lock, and the caller takes the lock again
 * to log and store what it needs. Null for anyone but an admin and for a missing site; an error sentence for a site that cannot
 * be called now (paused, not connected).
 */
export async function liveCall(ctx: RpcContext, actor: Actor, id: number, action: string, args: Record<string, unknown>, timeoutMs: number): Promise<{ site: KeyRow; result: CallResult } | { error: string } | null> {
  const site = await ctx.write(() => keyRow(ctx.sql, actor, id))
  if (!site) return null
  if (site.status === 'paused') return { error: SITE_MESSAGES.paused }
  if (site.status !== 'connected' || !site.ajax_url) return { error: SITE_MESSAGES.notConnected }
  const key = await signingKey(ctx.env.SETTINGS_KEY, site.public_key, site.private_key_enc)
  return { site, result: await callSite(site.ajax_url, id, key, action, args, timeoutMs) }
}

/**
 * A live call's entry in the activity log: `berhasil`; `gagal` when the site refused or failed; `tidak diketahui` when the command may
 * have reached the site without an answer coming back (a timeout, a server error, an answer that is not the connector's). `error` is why it
 * did not work, null when it did; `hint` says what to do when the outcome is not known; `note` is anything else to say. Returns the outcome.
 */
export function logLive(sql: SqlStorage, actor: Actor, site: KeyRow, action: ActivityAction, result: CallResult, error: string | null, target: string, hint: string, note = ''): string {
  const outcome = !error ? 'berhasil' : !result.ok && !result.uncertain ? 'gagal' : 'tidak diketahui'
  logActivity(sql, actor, site, action, outcome, target, [error, outcome === 'tidak diketahui' && hint, note].filter(Boolean).join(' '))
  return outcome
}

/** What to do after a call whose outcome is not known. */
export const UNKNOWN_HINTS = {
  state: 'Sinkronisasi berikutnya memastikan hasilnya.',
  count: 'Hitung ulang untuk melihat sisanya.',
  list: 'Muat ulang daftar untuk melihat hasilnya.',
} as const

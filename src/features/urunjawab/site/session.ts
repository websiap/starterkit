// Who a public page is for, and data for visitors kept for 30 seconds in the Worker (docs/urunjawab/SPEC.md, section 11).
import type { Context } from 'hono'
import type { AuthUser } from '@/features/auth/contract'
import { sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { Counts } from '../contract'

export type Session = { user: AuthUser; counts: Counts }
/** The signed-in person, or null. Without a session cookie nothing is asked. */
export async function sessionOf(c: Context<Env>): Promise<Session | null> {
  const token = sessionToken(c)
  if (!token) return null
  const db = database(c.env)
  const { user } = await db.authStatus(token)
  return user && !user.must_change_password ? { user, counts: await db.urunjawabCounts(user.id) } : null
}

const TTL = 30_000, MAX_ENTRIES = 300
const kept = new Map<string, { until: number; value: Promise<unknown> }>()
/** `load()` for a signed-in person; for a visitor what the last 30 seconds already loaded. */
export function forVisitors<T>(session: Session | null, key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
  if (session) return load()
  const entry = kept.get(key)
  if (entry && entry.until > now) return entry.value as Promise<T>
  if (kept.size >= MAX_ENTRIES) kept.clear()
  const value = load()
  kept.set(key, { until: now + TTL, value })
  // A failed load is not kept.
  value.catch(() => kept.delete(key))
  return value
}
/** After a write in this Worker: its visitors see it at once. */
export const forgetVisitors = () => kept.clear()

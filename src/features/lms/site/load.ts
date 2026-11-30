import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'

/**
 * Reads published content first; only when that finds nothing does it check whether the visitor is an admin, who may
 * see drafts (a preview, marked noindex). Anonymous visitors of published pages cost no session lookup.
 */
export async function withDrafts<T>(c: Context<Env>, read: (includeDrafts: boolean) => Promise<T | null>): Promise<{ value: T; preview: boolean } | null> {
  const value = await read(false)
  if (value) return { value, preview: false }
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (user?.role !== 'admin' || user.must_change_password) return null
  const draft = await read(true)
  return draft ? { value: draft, preview: true } : null
}

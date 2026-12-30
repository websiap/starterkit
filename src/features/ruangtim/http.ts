// Small helpers for the plugin's routes: read the session's user and ids, and answer a server result as JSON.
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { positiveId, type Failure } from './contract'
import type { OwnPassword } from './own-password'

/** The signed-in user's id (the starter checked the session before the route runs). */
export const userIdOf = (c: Context<Env>) => c.get('user').id

/** What a change that may open an admin account is confirmed with: the session, and `current_password` from the body. */
export const ownPasswordOf = (c: Context<Env>, body: Record<string, unknown> | null): OwnPassword => ({ token: sessionToken(c), password: body?.current_password })

/** A positive integer route parameter, or null. */
export const idParam = (c: Context<Env>, name = 'id') => positiveId(c.req.param(name))

export const invalid = (c: Context<Env>, error = 'Input tidak valid.') => c.json({ error }, 400)

/** A server result: its error with its status, or the value with `status` (200 by default). */
export function answer<T extends object>(c: Context<Env>, result: T | Failure, status: ContentfulStatusCode = 200) {
  if ('error' in result && 'status' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result, status)
}

/** The site's origin, for links in invitations. */
export const originOf = (c: Context<Env>) => new URL(c.req.url).origin

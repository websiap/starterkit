import type { Context, Handler } from 'hono'
import type { AuthUser } from '@/features/auth/contract'
import type { PublicSettings } from '@/features/settings/contract'

/**
 * `user` is set by the API middleware for every route outside /api/auth.
 * `publicSettings` is set for every page request (not for /api/*).
 */
export type Env = { Bindings: Cloudflare.Env; Variables: { user: AuthUser; publicSettings?: PublicSettings } }
/**
 * A route file's exports: its handlers, and for an API route `access = 'public'` when anyone may call it without a
 * session (a donation form, say). The browser checks (same Origin, JSON body) still apply to its writes.
 */
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler<Env>>> & { access?: 'public' }
/**
 * `routes/public/[...path].tsx`: asked, in plugin order, for a GET page no route answers (pages stored in the
 * database, say), before the 404 page. Returns `null` when the path is not its own.
 */
export type FallbackRoute = { GET: (c: Context<Env>) => Response | null | Promise<Response | null> }

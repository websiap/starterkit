import type { Context, Handler } from 'hono'
import type { AuthUser } from '@/features/auth/contract'
import type { PublicSettings } from '@/features/settings/contract'

/**
 * `user` is set by the API middleware for every route outside /api/auth. `renewSession` is set by `sessionStatus`
 * (features/auth/http.ts) when the session is due for a longer life; src/index.tsx renews it after the response is made.
 * `publicSettings` is set for every page request (not for /api/*) unless its public route exports `publicSettings = false`.
 * `spa` is set by spaPage(): the renderer gives the page the SPA's theme and stylesheet.
 * `pageTitle` is set by a server-rendered page's handler: its `<title>` is then "<pageTitle> · <site name>".
 */
export type Env = { Bindings: Cloudflare.Env; Variables: { user: AuthUser; publicSettings?: PublicSettings; spa?: boolean; pageTitle?: string; renewSession?: boolean } }
/**
 * A route file's exports: its handlers, and for an API route `access = 'public'` when anyone may call it without a
 * session (a donation form, say). The browser checks (same Origin, JSON body) still apply to its writes.
 * `upload = { maxSize }` makes the route's writes take `multipart/form-data` instead of JSON, up to `maxSize` bytes
 * instead of 512 KB (file uploads); the route checks each file's type and size itself.
 * For a public route (`routes/public/*.tsx`), `publicSettings = false` skips the per-request `publicSettings()`
 * Durable Object RPC when the handler renders its own response without reading `c.get('publicSettings')`.
 */
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler<Env>>> & {
  access?: 'public'
  upload?: { maxSize: number }
  publicSettings?: boolean
}
/**
 * `routes/public/[...path].tsx`: asked, in plugin order, for a page (GET or HEAD) no route answers (pages stored in the
 * database, say), before the 404 page. Returns `null` when the path is not its own.
 */
export type FallbackRoute = { GET: (c: Context<Env>) => Response | null | Promise<Response | null> }

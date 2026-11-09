import type { Handler } from 'hono'
import type { AuthUser } from '@/features/auth/contract'
import type { PublicSettings } from '@/features/settings/contract'

/**
 * `user` is set by the API middleware for every route outside /api/auth.
 * `publicSettings` is set for every page request (not for /api/*).
 */
export type Env = { Bindings: Cloudflare.Env; Variables: { user: AuthUser; publicSettings?: PublicSettings } }
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE', Handler<Env>>>

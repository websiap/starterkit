import type { Handler } from 'hono'
import type { AuthUser } from '@/features/auth/contract'
import type { PublicSettings } from '@/features/settings/contract'
import type { ResolvedBrand } from '@/features/infaq/brand'

/**
 * `user` is set by API middleware for authenticated routes (public donation endpoints are exempt).
 * `publicSettings` is set for every page request (not for /api/*).
 */
export type Env = { Bindings: Cloudflare.Env; Variables: { user: AuthUser; publicSettings?: PublicSettings; infaqBrand?: ResolvedBrand } }
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler<Env>>>

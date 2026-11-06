import type { Handler } from 'hono'
import type { AuthUser } from '@/features/auth/contract'

/** `user` is set by the API middleware for every route outside /api/auth. */
export type Env = { Bindings: Cloudflare.Env; Variables: { user: AuthUser } }
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE', Handler<Env>>>

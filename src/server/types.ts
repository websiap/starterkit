import type { Handler } from 'hono'

export type Env = { Bindings: { DB: D1Database } }
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE', Handler<Env>>>

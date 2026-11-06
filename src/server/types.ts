import type { Handler } from 'hono'

export type Env = { Bindings: Cloudflare.Env }
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE', Handler<Env>>>

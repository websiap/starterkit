import type { Handler } from 'hono'
import type { Db } from './db'

export type Env = { Bindings: { DB: DurableObjectNamespace<Db> } }
export type ServerRoute = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE', Handler<Env>>>

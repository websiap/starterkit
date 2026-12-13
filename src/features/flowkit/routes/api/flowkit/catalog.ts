import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { listAppCatalog } from '@/features/flowkit/apps/registry'

export const GET: Handler<Env> = (c) => c.json({ apps: listAppCatalog() })

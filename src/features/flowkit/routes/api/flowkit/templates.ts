import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { STARTER_TEMPLATES } from '@/features/flowkit/templates'

export const GET: Handler<Env> = (c) => c.json({ templates: STARTER_TEMPLATES })

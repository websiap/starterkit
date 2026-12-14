import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { configResponse } from '@/features/vaultkit/http'

export const GET = (c: Context<Env>) => c.json(configResponse(c))

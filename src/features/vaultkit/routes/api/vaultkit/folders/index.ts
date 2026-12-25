import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { saveWebFolder } from '@/features/vaultkit/web-routes'

export const POST = (c: Context<Env>) => saveWebFolder(c, null)

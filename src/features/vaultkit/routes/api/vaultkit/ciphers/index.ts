import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { saveWebCipher } from '@/features/vaultkit/web-routes'

export const POST = (c: Context<Env>) => saveWebCipher(c, null)

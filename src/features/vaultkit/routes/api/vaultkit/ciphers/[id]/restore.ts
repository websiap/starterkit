import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { moveWebCipher } from '@/features/vaultkit/web-routes'

export const PUT = (c: Context<Env>) => moveWebCipher(c, false)

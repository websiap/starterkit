import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { changeMany } from '@/features/vaultkit/cipher-routes'

export const PUT = (c: Context<Env>) => changeMany(c, () => 'restore')

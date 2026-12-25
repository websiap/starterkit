import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { changeMany } from '@/features/vaultkit/cipher-routes'

/** Moves many to the trash. */
export const PUT = (c: Context<Env>) => changeMany(c, () => 'trash')
/** Deletes many for good. */
export const POST = (c: Context<Env>) => changeMany(c, () => 'delete')

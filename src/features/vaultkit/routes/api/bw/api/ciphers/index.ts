import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { saveCipher } from '@/features/vaultkit/cipher-routes'

export const POST = (c: Context<Env>) => saveCipher(c, null)
export { ITEM_UPLOAD as upload } from '@/features/vaultkit/http'

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { CallbackSecret } from '@/features/merchants/contract'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { database } from '@/server/db'
import { randomHex, seal } from '@/server/crypto'

/** POST: generates a new callback signing secret, shown once. Later callbacks are signed with it. */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const result: CallbackSecret = { callback_secret: `gbc_${randomHex(32)}` }
  const saved = await database(c.env).setCallbackSecret(c.get('user').id, id, await seal(c.env.DATA_KEY, result.callback_secret), Date.now())
  return saved ? c.json(result, 201) : merchantMissing(c)
}

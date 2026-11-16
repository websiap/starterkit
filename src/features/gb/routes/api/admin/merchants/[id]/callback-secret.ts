import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { CallbackSecret } from '@/features/gb/merchants/contract'
import { merchantMissing, merchantParam } from '@/features/gb/merchants/http'
import { database } from '@/server/db'
import { randomHex, seal } from '@/features/gb/crypto'

/** POST: generates a new callback signing secret, shown once. Later callbacks are signed with it. */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const result: CallbackSecret = { callback_secret: `gbc_${randomHex(32)}` }
  const saved = await database(c.env).gbSetCallbackSecret(id, await seal(c.env.DATA_KEY, result.callback_secret), Date.now())
  return saved ? c.json(result, 201) : merchantMissing(c)
}

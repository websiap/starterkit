import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { ApiCredentials } from '@/features/merchants/contract'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { apiKeyHash } from '@/features/external/http'
import { database } from '@/server/db'
import { randomHex, seal } from '@/server/crypto'

/** POST: generates a new API key and secret, shown once. The previous pair stops working at once. */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const credentials: ApiCredentials = { api_key: `gbk_${randomHex(20)}`, api_secret: `gbs_${randomHex(32)}` }
  const saved = await database(c.env).setApiKey(c.get('user').id, id, await apiKeyHash(credentials.api_key), credentials.api_key.slice(0, 12),
    await seal(c.env.DATA_KEY, credentials.api_secret), Date.now())
  return saved ? c.json(credentials, 201) : merchantMissing(c)
}

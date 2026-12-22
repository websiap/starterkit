import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { appCaller, sendAsset } from '../../../../../http'

/** GET /api/assets/:id: the file, for its owner only. */
export const GET: Handler<Env> = async c => {
  const caller = await appCaller(c)
  if (!caller) return c.json({ error: 'Unauthorized' }, 401)
  return await sendAsset(c, caller.user.id) ?? c.json({ error: 'Asset not found' }, 404)
}

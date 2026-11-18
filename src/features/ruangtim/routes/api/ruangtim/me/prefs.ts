import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { prefsChange } from '../../../../contract'
import { answer, invalid, userIdOf } from '../../../../http'

// One change to my own settings: a tip seen, a favorite room, a room opened, the setup checklist dismissed.
export const PATCH: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = prefsChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimUpdatePrefs(userIdOf(c), change))
}

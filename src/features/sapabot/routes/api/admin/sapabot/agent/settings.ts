import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import type { AdminSettingsResult, SaveSettingsResult } from '@/features/settings/contract'

const answer = (c: Context<Env>, result: AdminSettingsResult | SaveSettingsResult) =>
  'errors' in result ? c.json({ errors: result.errors }, 422)
    : 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode)
      : c.json(result)

/** The settings of Agen Saya, for the Pemilik only. Of a key it tells only whether one is stored. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).sapabotAgentSettings(sessionToken(c)))

/** Body: `{ changes: { [key]: value | null } }`, as in the starter's settings: `null` is the default, or deletes a key. */
export const PUT: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  return answer(c, await database(c.env).sapabotSaveAgentSettings(sessionToken(c), input.changes))
}

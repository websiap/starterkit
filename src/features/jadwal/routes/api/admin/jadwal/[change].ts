import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { BadInput, readChange } from '@/features/jadwal/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** One change of `CHANGES`: `{ term, input }` answers the parts of the state it touched. */
export const POST: Handler<Env> = async c => {
  try {
    const { change, term, input } = readChange(c.req.param('change') ?? '', await jsonInput(c))
    const answer = await database(c.env).jadwalChange(c.get('user').id, term, change, input)
    return 'error' in answer ? c.json(answer, 409) : c.json(answer)
  } catch (error) {
    if (error instanceof BadInput) return c.json({ error: error.message }, 400)
    throw error
  }
}

import type { Handler } from 'hono'
import { isError, parseId } from '@/features/bukuwarga/contract'
import { LetterPaper } from '@/features/bukuwarga/letter-paper'
import { PRIVATE_PAGE } from '@/features/bukuwarga/paper'
import { houseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The same letter for the house it is about, while its session lasts. */
export const GET: Handler<Env> = async (c) => {
  for (const [name, value] of Object.entries(PRIVATE_PAGE)) c.header(name, value)
  const token = c.req.param('token')!, id = parseId(c.req.param('id')) ?? 0, letter = await database(c.env).bukuwargaHouseLetter(token, await houseSession(c), id)
  return isError(letter) ? c.notFound() : c.render(<LetterPaper letter={letter} signature={letter.signature === null ? null : `/api/bukuwarga/w/${token}/letters/${id}/signature`} />)
}

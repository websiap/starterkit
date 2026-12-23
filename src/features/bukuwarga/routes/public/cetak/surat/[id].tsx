import type { Handler } from 'hono'
import { isError, parseId } from '@/features/bukuwarga/contract'
import { officerId } from '@/features/bukuwarga/http'
import { LetterPaper } from '@/features/bukuwarga/letter-paper'
import { PRIVATE_PAGE } from '@/features/bukuwarga/paper'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** An approved letter, for a signed-in officer who sees letters. */
export const GET: Handler<Env> = async (c) => {
  for (const [name, value] of Object.entries(PRIVATE_PAGE)) c.header(name, value)
  const letter = await database(c.env).bukuwargaLetterGet(await officerId(c), parseId(c.req.param('id')) ?? 0)
  return isError(letter) ? c.notFound() : c.render(<LetterPaper letter={letter} signature={letter.signature === null ? null : `/api/bukuwarga/files/${letter.signature}`} />)
}

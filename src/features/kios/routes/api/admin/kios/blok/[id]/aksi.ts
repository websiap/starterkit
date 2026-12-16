import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { BlockAction } from '@/features/kios/contract'
import { answer, blockMissing, idOf, invalidId } from '@/features/kios/http'

/** The block menu: `{ kind: 'toggle', field }`, `{ kind: 'duplicate' }`, or `{ kind: 'move', pageId }`. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const action: BlockAction | null =
    body?.kind === 'toggle' && (body.field === 'visible' || body.field === 'highlight' || body.field === 'wiggle') ? { kind: 'toggle', field: body.field }
    : body?.kind === 'duplicate' ? { kind: 'duplicate' }
    : body?.kind === 'move' && idOf(body.pageId) !== null ? { kind: 'move', pageId: idOf(body.pageId)! }
    : null
  if (!action) return c.json({ error: 'Aksi blok tidak dikenal.' }, 400)
  return answer(c, await database(c.env).kiosBlockAction(id, action), blockMissing, body?.kind === 'duplicate' ? 201 : 200)
}

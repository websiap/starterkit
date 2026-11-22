import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { MAX_BULK, parseBulk } from '@/features/mailbox/contract'
import { deleteObjects } from '@/features/mailbox/files'
import { badRequest, caller, missingLabel } from '@/features/mailbox/http'

const INVALID = `Kirim ids (1 sampai ${MAX_BULK} id surat)`

/** `{ ids, patch }`: the same change for several emails. Ids out of reach are skipped, as missing ones. */
export const PATCH: Handler<Env> = async (c) => {
  const bulk = parseBulk(await jsonInput(c), true)
  if (!bulk?.patch) return badRequest(c, `${INVALID} dan patch (seperti PATCH satu surat).`)
  const result = await database(c.env).mailboxBulkUpdate(caller(c), bulk.ids, bulk.patch)
  return result === 'unknown-label' ? missingLabel(c) : c.json(result)
}

/** `{ ids }`: deletes for good those in the trash; the others are left alone. */
export const DELETE: Handler<Env> = async (c) => {
  const bulk = parseBulk(await jsonInput(c), false)
  if (!bulk) return badRequest(c, `${INVALID}.`)
  const { deleted, keys } = await database(c.env).mailboxBulkDelete(caller(c), bulk.ids)
  await deleteObjects(c.env.MAIL, keys)
  return c.json({ deleted })
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { deleteObjects, lostFiles } from '@/features/mailbox/files'
import { jsonInput } from '@/features/auth/http'
import { isId, parseEmailPatch, type EmailDetail } from '@/features/mailbox/contract'
import { badRequest, missingEmail, missingLabel } from '@/features/mailbox/http'

/** Opens the email and marks it read (the inbox is shared, so read for everyone). */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const opened = isId(id) ? await database(c.env).mailboxOpenEmail(id) : null
  if (!opened) return missingEmail(c)
  const { keys, ...email } = opened
  return c.json({ ...email, lost_files: await lostFiles(c.env.MAIL, keys) } satisfies EmailDetail)
}

export const PATCH: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!isId(id)) return missingEmail(c)
  const patch = parseEmailPatch(await jsonInput(c))
  if (!patch) return badRequest(c, 'Kirim read, starred, archived, atau trashed (true atau false), atau addLabel atau removeLabel (id label).')
  const email = await database(c.env).mailboxUpdateEmail(id, patch)
  if (email === 'unknown-label') return missingLabel(c)
  return email ? c.json(email) : missingEmail(c)
}

/** Deletes for good, from the trash only. The files go after the row. */
export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const keys = isId(id) ? await database(c.env).mailboxDeleteEmail(id) : null
  if (keys === null) return missingEmail(c)
  if (keys === 'not-trashed') return c.json({ error: 'Pindahkan email ke sampah dulu.' }, 409)
  await deleteObjects(c.env.MAIL, keys)
  return c.json({ deleted: true })
}

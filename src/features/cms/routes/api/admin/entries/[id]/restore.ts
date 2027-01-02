import type { Env } from '@/server/types'
import { isRevision } from '@/features/cms/entries/contract'
import { entryNotFound, expectedRevision, idParam, missingRevision, writeResponse } from '@/features/cms/entries/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

// { expectedRevision, revision }: copies `revision` into a new draft. It does not publish it.
export const POST = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return entryNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  if (!isRevision(request.body.revision)) return c.json({ error: 'Pilih versi yang akan dikembalikan.' }, 400)
  const result = await database(c.env).cmsRestoreEntryRevision(id, request.body.revision as number, request.expected, c.get('user').id)
  if (result && 'error' in result) return c.json({ error: 'Versi itu tidak ditemukan.' }, 404)
  // `leftOut` names what the restored version held that the type no longer can.
  if (result && 'entry' in result) return c.json({ ...result.entry, leftOut: 'leftOut' in result ? result.leftOut : [] })
  return writeResponse(c, result)
})

import type { Env } from '@/server/types'
import { parseEntryInput } from '@/features/cms/entries/contract'
import { entryNotFound, expectedRevision, idParam, missingRevision, writeResponse } from '@/features/cms/entries/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

// { expectedRevision }: the draft revision the admin is looking at. With { slug, parent, data } as well, those edits
// are saved and published in one write, or not at all.
export const POST = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return entryNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  if (request.body.data === undefined) return writeResponse(c, await database(c.env).cmsPublishEntry(id, request.expected))
  const input = parseEntryInput(request.body)
  if (!input) return c.json({ error: 'Kirim slug, parent, dan data entri.' }, 400)
  return writeResponse(c, await database(c.env).cmsSaveAndPublishEntry(id, input, request.expected, c.get('user').id))
})

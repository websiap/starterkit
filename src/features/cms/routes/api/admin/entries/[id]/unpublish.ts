import type { Env } from '@/server/types'
import { entryNotFound, expectedRevision, homePageResponse, idParam, missingRevision, writeResponse } from '@/features/cms/entries/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

// { expectedRevision }: the draft revision the admin is looking at.
export const POST = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return entryNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  const result = await database(c.env).cmsUnpublishEntry(id, request.expected)
  return result && 'home' in result ? homePageResponse(c) : writeResponse(c, result)
})

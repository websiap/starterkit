import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseEntryInput } from '@/features/cms/entries/contract'
import { blockedResponse, entryNotFound, expectedRevision, homePageResponse, idParam, missingRevision, writeResponse } from '@/features/cms/entries/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const entry = id ? await database(c.env).cmsGetEntry(id) : null
  return entry ? c.json(entry) : entryNotFound(c)
}

// Saves the working draft: { expectedRevision, slug, parent, data }. Public data does not change.
export const PUT = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return entryNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  const input = parseEntryInput(request.body)
  if (!input) return c.json({ error: 'Kirim slug, parent, dan data entri.' }, 400)
  return writeResponse(c, await database(c.env).cmsSaveEntryDraft(id, input, request.expected, c.get('user').id))
})

// DELETE /api/admin/entries/:id?expectedRevision=N
export const DELETE = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return entryNotFound(c)
  const expected = idParam(c.req.query('expectedRevision'))
  if (!expected) return missingRevision(c)
  const result = await database(c.env).cmsDeleteEntry(id, expected, c.get('user').id)
  if (!result) return entryNotFound(c)
  if ('home' in result) return homePageResponse(c)
  if ('blocked' in result) return blockedResponse(c, result.blocked, result.named)
  if ('conflict' in result) return writeResponse(c, result)
  return c.json(result)
})

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { expectedRevision, missingRevision } from '@/features/cms/entries/http'
import { templateId, templateNotFound, templateResponse } from '@/features/cms/templates/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => {
  const id = templateId(c)
  const template = id ? await database(c.env).cmsGetTemplate(id) : null
  return template ? c.json(template) : templateNotFound(c)
}

// Saves a draft: { expectedRevision, document }. Public pages keep the published revision.
export const PUT = changesPages(async (c) => {
  const id = templateId(c)
  if (!id) return templateNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  return templateResponse(c, await database(c.env).cmsSaveTemplateDraft(id, request.body.document, request.expected, c.get('user').id))
})

export const DELETE = changesPages(async (c) => {
  const id = templateId(c)
  const result = id ? await database(c.env).cmsDeleteTemplate(id) : null
  if (!result) return templateNotFound(c)
  return 'error' in result ? c.json({ error: result.error }, 409) : c.json(result)
})

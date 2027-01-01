import type { Env } from '@/server/types'
import { expectedRevision, missingRevision } from '@/features/cms/entries/http'
import { templateId, templateNotFound, templateResponse } from '@/features/cms/templates/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const POST = changesPages(async (c) => {
  const id = templateId(c)
  if (!id) return templateNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  return templateResponse(c, await database(c.env).cmsPublishTemplate(id, request.expected))
})

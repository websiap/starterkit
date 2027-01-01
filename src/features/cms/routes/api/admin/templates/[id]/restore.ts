import type { Env } from '@/server/types'
import { isRevision } from '@/features/cms/entries/contract'
import { expectedRevision, missingRevision } from '@/features/cms/entries/http'
import { templateId, templateNotFound, templateResponse } from '@/features/cms/templates/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

// { expectedRevision, revision }: copies a past layout into a new draft. Entries do not change.
export const POST = changesPages(async (c) => {
  const id = templateId(c)
  if (!id) return templateNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  if (!isRevision(request.body.revision)) return c.json({ error: 'Pilih revisi yang akan dipulihkan.' }, 400)
  const result = await database(c.env).cmsRestoreTemplateRevision(id, request.body.revision as number, request.expected, c.get('user').id)
  if (result && 'error' in result) return c.json({ error: 'Revisi tidak ditemukan.' }, 404)
  return templateResponse(c, result)
})

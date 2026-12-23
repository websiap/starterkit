import { jsonInput } from '@/features/auth/http'
import { api, badRequest, shown } from '@/features/alurkerja/api'
import { parsePositiveId, parseUpdateRunValuesInput } from '@/features/alurkerja/contract'
import { runView } from '@/features/alurkerja/views'

export const GET = api('read', async (c, db, { userId }) => {
  const id = parsePositiveId(c.req.param('id'))
  return id ? shown(await db.alurkerjaGetRun(userId, id), runView) : badRequest('ID eksekusi tidak valid.')
})

/** Fills in form fields: `{ values: { field_key: value } }`. */
export const PATCH = api('write', async (c, db, { userId }) => {
  const id = parsePositiveId(c.req.param('id'))
  const input = parseUpdateRunValuesInput(await jsonInput(c))
  return id && input ? shown(await db.alurkerjaUpdateRunValues(userId, id, input), runView) : badRequest('Data eksekusi tidak valid.')
})

import { api, badRequest, shown } from '@/features/alurkerja/api'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { workflowView } from '@/features/alurkerja/views'

export const GET = api('read', async (c, db, { userId }) => {
  const id = parsePositiveId(c.req.param('id'))
  return id ? shown(await db.alurkerjaGetWorkflow(userId, id), workflowView) : badRequest('ID alur kerja tidak valid.')
})

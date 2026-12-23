import { api, shown } from '@/features/alurkerja/api'
import { workflowSummary } from '@/features/alurkerja/views'

export const GET = api('read', async (c, db, { userId }) =>
  shown(await db.alurkerjaListLibrary(userId, { search: c.req.query('q') }), (data) => ({ workflows: data.workflows.map(workflowSummary) })))

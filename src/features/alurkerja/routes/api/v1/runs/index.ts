import { jsonInput } from '@/features/auth/http'
import { DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE } from '@/features/list/contract'
import { api, badRequest, shown } from '@/features/alurkerja/api'
import { parsePositiveId, parseStartRunInput } from '@/features/alurkerja/contract'
import { runSummary, runView } from '@/features/alurkerja/views'

/** `?q=&status=active|completed|archived&workflowId=&page=&size=`, latest change first. */
export const GET = api('read', async (c, db, { userId }) => {
  const { q = '', status, workflowId, page = '1', size = String(DEFAULT_PAGE_SIZE) } = c.req.query()
  const pageNo = parsePositiveId(page)
  const pageSize = parsePositiveId(size)
  const workflow = workflowId === undefined ? undefined : parsePositiveId(workflowId)
  if (!pageNo || pageNo > MAX_PAGE || !pageSize || pageSize > MAX_PAGE_SIZE || workflow === null) return badRequest('Parameter daftar tidak valid.')
  if (status !== undefined && !['active', 'completed', 'archived'].includes(status)) return badRequest('Status harus active, completed, atau archived.')
  const state = { q: q.trim().slice(0, 100), sort: '-updated_at', page: pageNo, size: pageSize, filters: { status: status ? [status] : [] } }
  return shown(await db.alurkerjaListReportRuns(userId, state, { workflowId: workflow, assigned: '' }), (data) => ({ total: data.total, runs: data.items.map(runSummary) }))
})

export const POST = api('write', async (c, db, { userId }) => {
  const input = parseStartRunInput(await jsonInput(c))
  return input ? shown(await db.alurkerjaStartRun(userId, input), runView, 201) : badRequest('Data eksekusi tidak valid.')
})

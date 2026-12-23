import { api, badRequest, shown } from '@/features/alurkerja/api'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { runView } from '@/features/alurkerja/views'

/** Completes a task. Approvals are left out of the API on purpose: a decision belongs to a person. */
export const POST = api('write', async (c, db, { userId }) => {
  const id = parsePositiveId(c.req.param('id'))
  const taskKey = c.req.param('taskKey')
  return id && taskKey ? shown(await db.alurkerjaCompleteTask(userId, id, taskKey), runView) : badRequest('Parameter tugas tidak valid.')
})

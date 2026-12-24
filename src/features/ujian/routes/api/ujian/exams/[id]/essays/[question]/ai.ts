import { suggestPoints } from '@/features/ujian/ai-ask'
import { isError } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

/** Suggested points for some answers. Nothing is saved. */
export const POST = route(async ({ db, user, id, input, param }) => { const ready = await db.ujianAiEssays(user, id, Number(param('question')), input.attempts); return isError(ready) ? ready : suggestPoints(ready.config, ready.task) })

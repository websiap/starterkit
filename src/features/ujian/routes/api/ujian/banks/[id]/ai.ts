import { writeQuestions } from '@/features/ujian/ai-ask'
import { isError } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

/** Questions from a text, for the import page. Nothing is saved. */
export const POST = route(async ({ db, user, id, input }) => { const ready = await db.ujianAiBank(user, id); return isError(ready) ? ready : writeQuestions(ready.config, input) })

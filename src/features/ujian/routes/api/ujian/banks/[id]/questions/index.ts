import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id, input }) => db.ujianQuestionSave(user, id, input), 201)
/** Several at once: `{ ids, active?, tags? }`. */
export const PATCH = route(({ db, user, id, input }) => db.ujianQuestionsChange(user, id, input))

import { idOf } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

/** `{ key, points }`: corrects a published question and grades everybody again. */
export const PUT = route(({ db, user, id, input, param }) => db.ujianKeyCorrect(user, id, idOf(param('question')) ?? 0, input))

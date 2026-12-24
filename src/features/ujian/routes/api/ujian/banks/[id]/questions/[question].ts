import { idOf } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

export const PUT = route(({ db, user, id, input, param }) => db.ujianQuestionSave(user, id, input, idOf(param('question')) ?? 0))
export const DELETE = route(({ db, user, id, param }) => db.ujianQuestionDelete(user, id, idOf(param('question')) ?? 0))
/** `{ to }`: its new place, from 0. */
export const PATCH = route(({ db, user, id, input, param }) => db.ujianQuestionMove(user, id, idOf(param('question')) ?? 0, input.to))

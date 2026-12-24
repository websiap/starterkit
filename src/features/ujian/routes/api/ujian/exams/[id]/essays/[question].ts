import { idOf } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

export const GET = route(({ db, user, id, param }) => db.ujianEssays(user, id, idOf(param('question')) ?? 0))
/** `{ grades: [{ attempt, points }] }` */
export const PUT = route(({ db, user, id, input, param }) => db.ujianEssayGrade(user, id, idOf(param('question')) ?? 0, input.grades))

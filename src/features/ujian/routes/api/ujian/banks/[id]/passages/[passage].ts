import { idOf } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

export const PUT = route(({ db, user, id, input, param }) => db.ujianPassageSave(user, id, input, idOf(param('passage')) ?? 0))
export const DELETE = route(({ db, user, id, param }) => db.ujianPassageDelete(user, id, idOf(param('passage')) ?? 0))

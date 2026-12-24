import { idOf } from '@/features/ujian/contract'
import { route } from '@/features/ujian/http'

export const GET = route(({ db, user, id, param }) => db.ujianReview(user, id, idOf(param('attempt')) ?? 0))

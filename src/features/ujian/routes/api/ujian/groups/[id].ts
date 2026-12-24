import { route } from '@/features/ujian/http'

export const PUT = route(({ db, user, id, input }) => db.ujianGroupSave(user, input, id))
export const DELETE = route(({ db, user, id }) => db.ujianGroupDelete(user, id))

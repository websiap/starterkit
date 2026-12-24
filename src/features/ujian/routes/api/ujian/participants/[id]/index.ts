import { route } from '@/features/ujian/http'

export const PUT = route(({ db, user, id, input }) => db.ujianParticipantUpdate(user, id, input))
export const DELETE = route(({ db, user, id }) => db.ujianParticipantDelete(user, id))

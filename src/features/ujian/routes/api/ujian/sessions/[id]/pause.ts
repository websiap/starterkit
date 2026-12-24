import { route } from '@/features/ujian/http'

/** `{ on }`: pause, or go on. */
export const POST = route(({ db, user, id, input }) => input.on === false ? db.ujianResume(user, id) : db.ujianPause(user, id))

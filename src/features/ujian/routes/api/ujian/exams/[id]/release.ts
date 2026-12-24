import { route } from '@/features/ujian/http'

/** `{ on }`: shows the results to participants, or takes them back. */
export const POST = route(({ db, user, id, input }) => db.ujianRelease(user, id, input.on !== false))

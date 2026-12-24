import { route } from '@/features/ujian/http'

/** Reads only; a POST because the chosen participants may be many. */
export const POST = route(({ db, user, id, input }) => db.ujianSessionNotes(user, id, input))

import { route } from '@/features/ujian/http'

export const GET = route(({ db, user, search }) => db.ujianParticipants(user, search))
export const POST = route(({ db, user, input }) => db.ujianParticipantCreate(user, input), 201)
/** Several at once: `{ ids, group_id }` or `{ ids, active }`. */
export const PATCH = route(({ db, user, input }) => db.ujianParticipantsChange(user, input))

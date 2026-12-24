import { route } from '@/features/ujian/http'

/** `{ text, attempt }`: without `attempt`, to everybody who is working. */
export const POST = route(({ db, user, id, input }) => db.ujianMessage(user, id, typeof input.attempt === 'number' ? input.attempt : null, input.text))

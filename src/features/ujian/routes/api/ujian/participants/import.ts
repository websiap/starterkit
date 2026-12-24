import { route } from '@/features/ujian/http'

/** `{ rows, commit }`: without `commit` it only says what would happen. */
export const POST = route(({ db, user, input }) => input.commit === true ? db.ujianParticipantsImport(user, input) : db.ujianParticipantsPreview(user, input))

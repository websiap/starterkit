import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id }) => db.ujianParticipantPin(user, id))

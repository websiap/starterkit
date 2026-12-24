import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, input }) => db.ujianParticipantCreate(user, input), 201)

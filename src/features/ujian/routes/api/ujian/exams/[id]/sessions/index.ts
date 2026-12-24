import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id, input }) => db.ujianSessionCreate(user, id, input), 201)

import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id, input }) => db.ujianPassageSave(user, id, input), 201)

import { route } from '@/features/ujian/http'

export const GET = route(({ db, user }) => db.ujianGroups(user))
export const POST = route(({ db, user, input }) => db.ujianGroupSave(user, input), 201)

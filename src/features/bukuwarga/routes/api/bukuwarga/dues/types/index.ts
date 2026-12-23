import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaDuesTypeList(user))
export const POST = route(({ db, user, input }) => db.bukuwargaDuesTypeCreate(user, input), 201)

import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaCategoryList(user))
export const POST = route(({ db, user, input }) => db.bukuwargaCategorySave(user, input), 201)

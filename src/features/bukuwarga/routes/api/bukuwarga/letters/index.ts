import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => db.bukuwargaLetterList(user, search))
export const POST = route(({ db, user, input }) => db.bukuwargaLetterCreate(user, input), 201)

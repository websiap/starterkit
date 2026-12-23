import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => db.bukuwargaEntryList(user, search))
export const POST = route(({ db, user, input }) => db.bukuwargaEntryCreate(user, input), 201)

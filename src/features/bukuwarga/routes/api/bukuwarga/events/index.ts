import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaEventList(user))
export const POST = route(({ db, user, input }) => db.bukuwargaEventSave(user, input), 201)

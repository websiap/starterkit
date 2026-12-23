import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, id }) => db.bukuwargaHouseGet(user, id))
export const PUT = route(({ db, user, id, input }) => db.bukuwargaHouseUpdate(user, id, input))
export const DELETE = route(({ db, user, id }) => db.bukuwargaHouseDelete(user, id))

import { route } from '@/features/bukuwarga/http'

export const PUT = route(({ db, user, id, input }) => db.bukuwargaDuesTypeUpdate(user, id, input))
export const DELETE = route(({ db, user, id }) => db.bukuwargaDuesTypeDelete(user, id))

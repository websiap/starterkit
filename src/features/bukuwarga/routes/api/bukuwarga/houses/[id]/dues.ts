import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, id }) => db.bukuwargaHouseDues(user, id))
/** `{ billedFrom, opening, note }` */
export const PUT = route(({ db, user, id, input }) => db.bukuwargaHouseBilling(user, id, input))

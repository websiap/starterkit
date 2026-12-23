import { route } from '@/features/bukuwarga/http'

export const PUT = route(({ db, user, id, input }) => db.bukuwargaEventSave(user, input, id))
export const DELETE = route(({ db, user, id }) => db.bukuwargaEventDelete(user, id))

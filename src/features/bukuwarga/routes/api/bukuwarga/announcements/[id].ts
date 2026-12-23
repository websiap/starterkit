import { route } from '@/features/bukuwarga/http'

export const PUT = route(({ db, user, id, input }) => db.bukuwargaAnnouncementSave(user, input, id))
export const DELETE = route(({ db, user, id }) => db.bukuwargaAnnouncementDelete(user, id))

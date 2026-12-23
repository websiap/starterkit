import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaLinkGet(user))
export const PUT = route(({ db, user, input }) => db.bukuwargaLinkSave(user, input))

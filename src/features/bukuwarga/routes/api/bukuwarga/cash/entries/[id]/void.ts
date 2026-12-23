import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, id, input }) => db.bukuwargaEntryVoid(user, id, input))

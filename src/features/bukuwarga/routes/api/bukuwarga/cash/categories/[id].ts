import { route } from '@/features/bukuwarga/http'

export const PUT = route(({ db, user, id, input }) => db.bukuwargaCategorySave(user, input, id))

import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, input }) => db.bukuwargaOpeningSet(user, input), 201)

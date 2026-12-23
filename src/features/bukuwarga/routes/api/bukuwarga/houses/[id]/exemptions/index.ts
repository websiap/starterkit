import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, id, input }) => db.bukuwargaExemptionSave(user, id, input), 201)

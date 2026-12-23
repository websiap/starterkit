import { route } from '@/features/bukuwarga/http'

export const PUT = route(({ db, user, id, input }) => db.bukuwargaStaffSet(user, id, input))

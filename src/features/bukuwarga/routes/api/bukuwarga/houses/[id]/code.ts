import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, id }) => db.bukuwargaHouseCode(user, id))

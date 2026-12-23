import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, id }) => db.bukuwargaHouseBilled(user, id))

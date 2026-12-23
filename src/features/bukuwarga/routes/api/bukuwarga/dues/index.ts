import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => db.bukuwargaDuesGrid(user, search))

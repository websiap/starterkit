import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => db.bukuwargaHouseList(user, search))
export const POST = route(({ db, user, input }) => db.bukuwargaHouseCreate(user, input), 201)

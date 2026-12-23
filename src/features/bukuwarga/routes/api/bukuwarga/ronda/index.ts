import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaRondaList(user))
export const POST = route(({ db, user, input }) => db.bukuwargaRondaSave(user, input), 201)

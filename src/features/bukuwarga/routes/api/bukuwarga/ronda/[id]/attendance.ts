import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, id, search }) => db.bukuwargaRondaNight(user, id, new URLSearchParams(search).get('date') ?? ''))
export const PUT = route(({ db, user, id, input }) => db.bukuwargaRondaAttend(user, id, input))

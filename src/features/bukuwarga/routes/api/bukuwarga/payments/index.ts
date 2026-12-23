import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => db.bukuwargaPaymentList(user, search))
export const POST = route(({ db, user, input }) => db.bukuwargaPay(user, input), 201)

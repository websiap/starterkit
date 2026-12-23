import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, param }) => db.bukuwargaMonthClose(user, param('month')), 201)

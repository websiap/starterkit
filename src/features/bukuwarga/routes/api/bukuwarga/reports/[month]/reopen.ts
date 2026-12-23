import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, param, input }) => db.bukuwargaMonthReopen(user, param('month'), input))

import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, param }) => db.bukuwargaReport(user, param('month')))

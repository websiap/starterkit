import { route } from '@/features/bukuwarga/http'

export const DELETE = route(({ db, user, id, param }) => db.bukuwargaDuesRateDelete(user, id, param('month')))

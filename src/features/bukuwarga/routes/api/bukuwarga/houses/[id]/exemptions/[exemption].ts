import { route } from '@/features/bukuwarga/http'

export const PUT = route(({ db, user, id, input, param }) => db.bukuwargaExemptionSave(user, id, input, Number(param('exemption')) || -1))
export const DELETE = route(({ db, user, id, param }) => db.bukuwargaExemptionDelete(user, id, Number(param('exemption')) || -1))

import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => { const params = new URLSearchParams(search); return db.bukuwargaRondaRecap(user, params.get('from') ?? '', params.get('to') ?? '') })

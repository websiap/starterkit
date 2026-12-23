import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user, search }) => db.bukuwargaProofList(user, search, false))

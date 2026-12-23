import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user }) => db.bukuwargaLinkReplace(user))

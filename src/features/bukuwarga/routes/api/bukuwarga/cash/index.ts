import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaCash(user))

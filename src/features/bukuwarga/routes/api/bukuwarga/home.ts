import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaHome(user))
/** Skips a first-run step. */
export const POST = route(({ db, user, input }) => db.bukuwargaSetupSkip(user, input))

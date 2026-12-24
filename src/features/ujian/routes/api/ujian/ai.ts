import { route } from '@/features/ujian/http'

/** Whether AI help is set up. */
export const GET = route(({ db, user }) => db.ujianAi(user))

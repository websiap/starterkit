import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id }) => db.ujianSessionClose(user, id))

import { route } from '@/features/ujian/http'

export const GET = route(({ db, user, id }) => db.ujianAnalysis(user, id))

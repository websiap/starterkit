import { route } from '@/features/ujian/http'

export const PUT = route(({ db, user, id, input }) => db.ujianExamUpdate(user, id, input))

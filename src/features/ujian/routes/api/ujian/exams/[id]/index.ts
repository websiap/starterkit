import { route } from '@/features/ujian/http'

export const GET = route(({ db, user, id }) => db.ujianExam(user, id))
export const PUT = route(({ db, user, id, input }) => db.ujianExamUpdate(user, id, input))

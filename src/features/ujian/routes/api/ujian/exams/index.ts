import { route } from '@/features/ujian/http'

export const GET = route(({ db, user }) => db.ujianExams(user))
export const POST = route(({ db, user, input }) => db.ujianExamCreate(user, input), 201)

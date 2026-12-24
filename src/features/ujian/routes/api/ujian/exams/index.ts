import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, input }) => db.ujianExamCreate(user, input), 201)

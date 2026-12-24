import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id, input }) => db.ujianExamAdd(user, id, Array.isArray(input.ids) ? input.ids as number[] : []), 201)

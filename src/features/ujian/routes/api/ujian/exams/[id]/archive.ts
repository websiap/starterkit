import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id, input }) => db.ujianExamArchive(user, id, input.on !== false))

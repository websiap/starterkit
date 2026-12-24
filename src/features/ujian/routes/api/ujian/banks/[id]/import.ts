import { route } from '@/features/ujian/http'

/** `{ questions, passages }`: what the import page read and the teacher looked at. All or none. */
export const POST = route(({ db, user, id, input }) => db.ujianQuestionsImport(user, id, input), 201)

import { route } from '@/features/ujian/http'

/** A POST, because it carries the title that an admin types when the exam has results. */
export const POST = route(({ db, user, id, input }) => db.ujianExamDelete(user, id, input.title))

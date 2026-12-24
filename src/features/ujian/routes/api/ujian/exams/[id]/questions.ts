import { route } from '@/features/ujian/http'

const list = (ids: unknown) => Array.isArray(ids) ? ids as number[] : []
export const POST = route(({ db, user, id, input }) => db.ujianExamAdd(user, id, list(input.ids)), 201)
/** The draft's questions in this order; those left out are taken off. */
export const PUT = route(({ db, user, id, input }) => db.ujianExamArrange(user, id, list(input.ids)))

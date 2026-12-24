import { namedCaller, open } from '@/features/ujian/http'

export const access = 'public'
/** After a proctor's reset, on this device: `{ code }` for an open link. */
export const POST = open(async ({ c, db, id, input }) => db.ujianTake({ id }, await namedCaller(c), input))

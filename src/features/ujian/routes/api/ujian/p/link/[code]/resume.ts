import { namedCaller, open } from '@/features/ujian/http'

export const access = 'public'
/** After a proctor's reset, on another device: `{ code }`. */
export const POST = open(async ({ c, db, param, input }) => db.ujianTake({ code: param('code') }, await namedCaller(c), input))

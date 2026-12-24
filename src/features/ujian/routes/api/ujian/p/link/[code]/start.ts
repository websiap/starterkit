import { namedCaller, open } from '@/features/ujian/http'

export const access = 'public'
export const POST = open(async ({ c, db, input, param }) => db.ujianStart(param('code'), await namedCaller(c), input))

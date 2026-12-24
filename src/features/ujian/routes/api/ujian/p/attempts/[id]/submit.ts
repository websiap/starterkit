import { open } from '@/features/ujian/http'

export const access = 'public'
export const POST = open(({ db, caller, id, input }) => db.ujianSubmit(id, caller, input))

import { open } from '@/features/ujian/http'

export const access = 'public'
export const GET = open(({ db, caller, id }) => db.ujianAttempt(id, caller))
export const PUT = open(({ db, caller, id, input }) => db.ujianSave(id, caller, input))

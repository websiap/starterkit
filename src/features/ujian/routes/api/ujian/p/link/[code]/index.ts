import { open } from '@/features/ujian/http'

export const access = 'public'
export const GET = open(({ db, caller, param }) => db.ujianLink(param('code'), caller))

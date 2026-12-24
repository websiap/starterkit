import { route } from '@/features/ujian/http'

export const POST = route(({ db, user }) => db.ujianSampleCreate(user), 201)
export const DELETE = route(({ db, user }) => db.ujianSampleDelete(user))

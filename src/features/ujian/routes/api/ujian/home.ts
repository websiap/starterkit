import { route } from '@/features/ujian/http'

export const GET = route(({ db, user }) => db.ujianHome(user))

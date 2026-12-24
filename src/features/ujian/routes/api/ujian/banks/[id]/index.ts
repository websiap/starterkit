import { route } from '@/features/ujian/http'

export const GET = route(({ db, user, id }) => db.ujianBank(user, id))
export const PUT = route(({ db, user, id, input }) => db.ujianBankUpdate(user, id, input))
export const DELETE = route(({ db, user, id }) => db.ujianBankDelete(user, id))

import { route } from '@/features/ujian/http'

export const POST = route(({ db, user, id }) => db.ujianBankCopy(user, id), 201)

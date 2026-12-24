import { route } from '@/features/ujian/http'

export const GET = route(({ db, user }) => db.ujianBanks(user))
export const POST = route(({ db, user, input }) => db.ujianBankCreate(user, input), 201)

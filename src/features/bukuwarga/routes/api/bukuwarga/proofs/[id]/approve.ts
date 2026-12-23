import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, id, input }) => db.bukuwargaProofApprove(user, id, input), 201)

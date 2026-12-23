import { route } from '@/features/bukuwarga/http'

export const GET = route(({ db, user }) => db.bukuwargaAnnouncementList(user))
export const POST = route(({ db, user, input }) => db.bukuwargaAnnouncementSave(user, input), 201)

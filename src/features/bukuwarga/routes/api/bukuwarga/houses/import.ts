import { route } from '@/features/bukuwarga/http'

export const POST = route(({ db, user, input }) => input.commit === true ? db.bukuwargaHouseImport(user, input.records) : db.bukuwargaHouseImportPreview(user, input.records))

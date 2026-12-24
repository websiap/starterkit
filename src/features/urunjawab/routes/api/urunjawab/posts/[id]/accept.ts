import { onRecord } from '../../../../../http'

export const POST = onRecord((db, user, id) => db.urunjawabAccept(user, id, true))
export const DELETE = onRecord((db, user, id) => db.urunjawabAccept(user, id, false))

import { onRecord } from '../../../../../http'

export const PUT = onRecord((db, _user, id) => db.urunjawabSetModerator(id, true))
export const DELETE = onRecord((db, _user, id) => db.urunjawabSetModerator(id, false))

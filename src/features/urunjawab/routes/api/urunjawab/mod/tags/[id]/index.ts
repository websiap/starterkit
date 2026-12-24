import { onRecord } from '../../../../../../http'

export const PUT = onRecord((db, user, id, body) => db.urunjawabSaveTag(user, id, body))
export const DELETE = onRecord((db, user, id) => db.urunjawabDeleteTag(user, id))

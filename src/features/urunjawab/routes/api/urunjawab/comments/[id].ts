import { onRecord } from '../../../../http'

export const DELETE = onRecord((db, user, id) => db.urunjawabDeleteComment(user, id))

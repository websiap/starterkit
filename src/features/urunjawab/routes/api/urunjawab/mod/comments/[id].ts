import { onRecord } from '../../../../../http'

/** Erases a deleted comment for good. */
export const DELETE = onRecord((db, user, id) => db.urunjawabEraseComment(user, id))

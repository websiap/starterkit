import { onRecord } from '../../../../../../http'

/** Erases a deleted post for good. */
export const DELETE = onRecord((db, user, id) => db.urunjawabErasePost(user, id))

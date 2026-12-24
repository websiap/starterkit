import { onRecord } from '../../../../../../http'

export const POST = onRecord((db, user, id) => db.urunjawabRestore(user, id))

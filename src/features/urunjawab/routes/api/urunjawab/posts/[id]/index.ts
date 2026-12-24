import { onRecord } from '../../../../../http'

export const GET = onRecord((db, user, id) => db.urunjawabEditable(user, id))
export const PUT = onRecord((db, user, id, body) => db.urunjawabEdit(user, id, body))
export const DELETE = onRecord((db, user, id) => db.urunjawabDelete(user, id))

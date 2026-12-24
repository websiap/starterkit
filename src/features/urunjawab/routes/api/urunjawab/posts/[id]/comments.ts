import { onRecord } from '../../../../../http'

export const POST = onRecord((db, user, id, body) => db.urunjawabComment(user, id, body.body), 201)

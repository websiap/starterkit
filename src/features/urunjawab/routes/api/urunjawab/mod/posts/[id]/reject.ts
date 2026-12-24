import { onRecord } from '../../../../../../http'

export const POST = onRecord((db, user, id, body) => db.urunjawabReject(user, id, body.reason))

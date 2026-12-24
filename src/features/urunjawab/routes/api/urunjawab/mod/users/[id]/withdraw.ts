import { onRecord } from '../../../../../../http'

export const POST = onRecord((db, user, id) => db.urunjawabWithdraw(user, id))

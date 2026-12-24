import { onRecord } from '../../../../../http'

/** Deletes what was reported. */
export const DELETE = onRecord((db, user, id) => db.urunjawabSettle(user, id, true))
/** Dismisses the report. */
export const POST = onRecord((db, user, id) => db.urunjawabSettle(user, id, false))

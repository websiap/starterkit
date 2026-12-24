import { CLOSE_REASONS, fail, positiveId, type CloseReason } from '../../../../../contract'
import { onRecord } from '../../../../../http'

export const POST = onRecord(async (db, user, id, body) => {
  if (typeof body.reason !== 'string' || !Object.hasOwn(CLOSE_REASONS, body.reason)) return fail('Pilih alasan menutup.')
  return db.urunjawabClose(user, id, body.reason as CloseReason, positiveId(body.duplicate_of))
})
export const DELETE = onRecord((db, user, id) => db.urunjawabReopen(user, id))
